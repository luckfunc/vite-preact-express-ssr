use axum::body::Body;
use axum::http::{StatusCode, header};
use axum::response::Response;
use bytes::Bytes;
use std::convert::Infallible;
use std::future::Future;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

/// Ergonomic handle for pushing HTML chunks into an active streaming SSR response.
pub struct HtmlStream {
    tx: mpsc::Sender<Result<Bytes, Infallible>>,
}

impl HtmlStream {
    /// Sends an HTML chunk to the client. Returns `false` if the client disconnected.
    pub async fn send(&self, chunk: impl Into<Bytes>) -> bool {
        self.tx.send(Ok(chunk.into())).await.is_ok()
    }
}

/// Creates a true streaming HTML SSR response that guarantees sub-ms TTFB:
///
/// 1. `head_chunk` (`<!DOCTYPE html>...<head>...<body>`) is queued synchronously *before*
///    spawning `producer`, so Hyper flushes `<head>` and inlined critical CSS immediately.
/// 2. `producer` runs asynchronously to stream shell and deferred data chunks as they resolve.
pub fn stream_html_page<F, Fut>(head_chunk: String, producer: F) -> Response
where
    F: FnOnce(HtmlStream) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    let (tx, rx) = mpsc::channel::<Result<Bytes, Infallible>>(4);
    let _ = tx.try_send(Ok(Bytes::from(head_chunk)));

    tokio::spawn(async move {
        let stream = HtmlStream { tx };
        producer(stream).await;
    });

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-cache")
        .header("x-ssr-mode", "streaming")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .expect("valid streaming response")
}
