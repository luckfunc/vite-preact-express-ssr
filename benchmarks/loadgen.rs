use std::env;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

struct Config {
    host: String,
    port: u16,
    path: String,
    accept_encoding: String,
    connections: usize,
    warmup_secs: u64,
    duration_secs: u64,
}

struct WorkerStats {
    requests: u64,
    errors: u64,
    bytes: u64,
    latencies_us: Vec<u64>,
    ttfb_us: Vec<u64>,
}

fn parse_args() -> Result<Config, String> {
    let mut host = String::from("127.0.0.1");
    let mut port: u16 = 3000;
    let mut path = String::from("/");
    let mut accept_encoding = String::from("identity");
    let mut connections: usize = 64;
    let mut warmup_secs: u64 = 1;
    let mut duration_secs: u64 = 5;

    let args: Vec<String> = env::args().collect();
    let mut i = 1;
    while i < args.len() {
        let key = args[i].as_str();
        if i + 1 >= args.len() {
            return Err(format!("Missing value for {key}"));
        }
        let val = &args[i + 1];
        match key {
            "--host" => host = val.clone(),
            "--port" => port = val.parse().map_err(|_| format!("Invalid port: {val}"))?,
            "--path" => path = val.clone(),
            "--encoding" => accept_encoding = val.clone(),
            "--connections" => {
                connections = val
                    .parse()
                    .map_err(|_| format!("Invalid connections: {val}"))?
            }
            "--warmup" => {
                warmup_secs = val.parse().map_err(|_| format!("Invalid warmup: {val}"))?
            }
            "--duration" => {
                duration_secs = val
                    .parse()
                    .map_err(|_| format!("Invalid duration: {val}"))?
            }
            _ => return Err(format!("Unknown argument: {key}")),
        }
        i += 2;
    }

    Ok(Config {
        host,
        port,
        path,
        accept_encoding,
        connections,
        warmup_secs,
        duration_secs,
    })
}

fn connect(addr: &str) -> io::Result<BufReader<TcpStream>> {
    let stream = TcpStream::connect(addr)?;
    stream.set_nodelay(true)?;
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    stream.set_write_timeout(Some(Duration::from_secs(10)))?;
    Ok(BufReader::with_capacity(16 * 1024, stream))
}

fn read_response(
    reader: &mut BufReader<TcpStream>,
    line_buf: &mut String,
    scratch: &mut [u8],
) -> io::Result<(u16, u64, bool)> {
    let mut total_bytes: u64 = 0;

    line_buf.clear();
    let n = reader.read_line(line_buf)?;
    if n == 0 {
        return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof"));
    }
    total_bytes += n as u64;

    let status = line_buf
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "bad status line"))?;

    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;
    let mut close_conn = false;

    loop {
        line_buf.clear();
        let n = reader.read_line(line_buf)?;
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof headers"));
        }
        total_bytes += n as u64;
        if line_buf == "\r\n" || line_buf == "\n" {
            break;
        }
        if let Some((name, val)) = line_buf.split_once(':') {
            let val = val.trim();
            if name.eq_ignore_ascii_case("content-length") {
                content_length = val.parse::<usize>().ok();
            } else if name.eq_ignore_ascii_case("transfer-encoding")
                && val.to_ascii_lowercase().contains("chunked")
            {
                is_chunked = true;
            } else if name.eq_ignore_ascii_case("connection") && val.eq_ignore_ascii_case("close") {
                close_conn = true;
            }
        }
    }

    if is_chunked {
        loop {
            line_buf.clear();
            let n = reader.read_line(line_buf)?;
            if n == 0 {
                return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "eof chunk"));
            }
            total_bytes += n as u64;
            let size_str = line_buf.trim().split(';').next().unwrap_or("0");
            let chunk_size = usize::from_str_radix(size_str, 16)
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "bad chunk size"))?;
            if chunk_size == 0 {
                // Consume trailing CRLF (and optional trailer headers)
                loop {
                    line_buf.clear();
                    let n = reader.read_line(line_buf)?;
                    total_bytes += n as u64;
                    if n == 0 || line_buf == "\r\n" || line_buf == "\n" {
                        break;
                    }
                }
                break;
            }
            let mut remaining = chunk_size + 2; // chunk data + trailing \r\n
            while remaining > 0 {
                let to_read = remaining.min(scratch.len());
                reader.read_exact(&mut scratch[..to_read])?;
                remaining -= to_read;
                total_bytes += to_read as u64;
            }
        }
    } else if let Some(mut remaining) = content_length {
        while remaining > 0 {
            let to_read = remaining.min(scratch.len());
            reader.read_exact(&mut scratch[..to_read])?;
            remaining -= to_read;
            total_bytes += to_read as u64;
        }
    }

    Ok((status, total_bytes, close_conn))
}

fn percentile(sorted: &[u64], pct: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((pct / 100.0) * (sorted.len().saturating_sub(1)) as f64).round() as usize;
    sorted[idx.min(sorted.len() - 1)] as f64 / 1000.0
}

fn average_ms(values: &[u64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let sum: u128 = values.iter().map(|&v| v as u128).sum();
    (sum as f64 / values.len() as f64) / 1000.0
}

fn main() {
    let config = match parse_args() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("loadgen error: {err}");
            std::process::exit(1);
        }
    };

    let addr = format!("{}:{}", config.host, config.port);
    let request = format!(
        "GET {} HTTP/1.1\r\nHost: {}\r\nConnection: keep-alive\r\nAccept-Encoding: {}\r\n\r\n",
        config.path, addr, config.accept_encoding
    );
    let request_bytes = Arc::new(request.into_bytes());
    let addr = Arc::new(addr);
    let recording = Arc::new(AtomicBool::new(false));
    let stop = Arc::new(AtomicBool::new(false));

    let mut handles = Vec::with_capacity(config.connections);
    for _ in 0..config.connections {
        let addr = Arc::clone(&addr);
        let req = Arc::clone(&request_bytes);
        let recording = Arc::clone(&recording);
        let stop = Arc::clone(&stop);

        handles.push(thread::spawn(move || {
            let mut stats = WorkerStats {
                requests: 0,
                errors: 0,
                bytes: 0,
                latencies_us: Vec::with_capacity(8192),
                ttfb_us: Vec::with_capacity(8192),
            };
            let mut line_buf = String::with_capacity(256);
            let mut scratch = vec![0u8; 16 * 1024];
            let mut conn: Option<BufReader<TcpStream>> = None;

            while !stop.load(Ordering::Relaxed) {
                if conn.is_none() {
                    match connect(&addr) {
                        Ok(r) => conn = Some(r),
                        Err(_) => {
                            if recording.load(Ordering::Relaxed) {
                                stats.errors += 1;
                            }
                            thread::sleep(Duration::from_millis(1));
                            continue;
                        }
                    }
                }

                let reader = conn.as_mut().unwrap();
                let start = Instant::now();
                if reader.get_mut().write_all(&req).is_err() {
                    conn = None;
                    continue;
                }

                // Wait for first byte of response to measure TTFB accurately.
                match reader.fill_buf() {
                    Ok(buf) if !buf.is_empty() => {}
                    _ => {
                        conn = None;
                        continue;
                    }
                }
                let ttfb = start.elapsed().as_micros() as u64;

                match read_response(reader, &mut line_buf, &mut scratch) {
                    Ok((status, bytes, close_conn)) => {
                        let total = start.elapsed().as_micros() as u64;
                        if close_conn {
                            conn = None;
                        }
                        if recording.load(Ordering::Relaxed) {
                            if (200..400).contains(&status) {
                                stats.requests += 1;
                                stats.bytes += bytes;
                                stats.latencies_us.push(total);
                                stats.ttfb_us.push(ttfb);
                            } else {
                                stats.errors += 1;
                            }
                        }
                    }
                    Err(_) => {
                        conn = None;
                        if recording.load(Ordering::Relaxed) {
                            stats.errors += 1;
                        }
                    }
                }
            }

            stats
        }));
    }

    if config.warmup_secs > 0 {
        thread::sleep(Duration::from_secs(config.warmup_secs));
    }

    let measure_start = Instant::now();
    recording.store(true, Ordering::Relaxed);
    thread::sleep(Duration::from_secs(config.duration_secs));
    stop.store(true, Ordering::Relaxed);
    let elapsed_secs = measure_start.elapsed().as_secs_f64();

    let mut total_requests: u64 = 0;
    let mut total_errors: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut all_latencies = Vec::new();
    let mut all_ttfb = Vec::new();

    for handle in handles {
        let s = handle.join().expect("worker thread panicked");
        total_requests += s.requests;
        total_errors += s.errors;
        total_bytes += s.bytes;
        all_latencies.extend(s.latencies_us);
        all_ttfb.extend(s.ttfb_us);
    }

    all_latencies.sort_unstable();
    all_ttfb.sort_unstable();

    let rps = total_requests as f64 / elapsed_secs;
    let throughput_mb_s = (total_bytes as f64 / elapsed_secs) / (1024.0 * 1024.0);

    println!(
        "{{\"requests\":{},\"errors\":{},\"durationSecs\":{:.3},\"rps\":{:.1},\"throughputMbPerSec\":{:.2},\"latencyMs\":{{\"avg\":{:.3},\"p50\":{:.3},\"p95\":{:.3},\"p99\":{:.3}}},\"ttfbMs\":{{\"avg\":{:.3},\"p50\":{:.3},\"p95\":{:.3},\"p99\":{:.3}}}}}",
        total_requests,
        total_errors,
        elapsed_secs,
        rps,
        throughput_mb_s,
        average_ms(&all_latencies),
        percentile(&all_latencies, 50.0),
        percentile(&all_latencies, 95.0),
        percentile(&all_latencies, 99.0),
        average_ms(&all_ttfb),
        percentile(&all_ttfb, 50.0),
        percentile(&all_ttfb, 95.0),
        percentile(&all_ttfb, 99.0),
    );
}
