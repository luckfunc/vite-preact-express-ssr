package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestProductionServer(t *testing.T) {
	clientDir := filepath.Join("..", "..", "dist", "client")
	handler, err := NewHandler(Config{
		IsProduction: true,
		ClientDir:    clientDir,
	})
	if err != nil {
		t.Fatalf("NewHandler failed (run `pnpm build:client` first): %v", err)
	}

	ts := httptest.NewServer(handler)
	defer ts.Close()

	// Health check
	res, err := http.Get(ts.URL + "/health")
	if err != nil {
		t.Fatalf("GET /health: %v", err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != http.StatusOK || string(body) != "ok" {
		t.Fatalf("unexpected /health: status=%d body=%q", res.StatusCode, string(body))
	}

	// Favicon
	res, err = http.Get(ts.URL + "/favicon.ico")
	if err != nil {
		t.Fatalf("GET /favicon.ico: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for /favicon.ico, got %d", res.StatusCode)
	}

	// Hidden manifest must not be exposed publicly
	res, err = http.Get(ts.URL + "/.vite/manifest.json")
	if err != nil {
		t.Fatalf("GET /.vite/manifest.json: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for /.vite/manifest.json, got %d", res.StatusCode)
	}

	// 404 route
	res, err = http.Get(ts.URL + "/missing")
	if err != nil {
		t.Fatalf("GET /missing: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for /missing, got %d", res.StatusCode)
	}

	styleRe := regexp.MustCompile(`<link rel="stylesheet" href="([^"]+)"`)
	scriptRe := regexp.MustCompile(`<script type="module" src="([^"]+)"`)
	propsRe := regexp.MustCompile(`<script type="application/json" data-island-props>([^<]+)</script>`)

	routes := []struct {
		url   string
		title string
		css   string
	}{
		{url: "/", title: "Home Page", css: ".home-page"},
		{url: "/about", title: "About Us", css: ".about-page"},
	}

	for _, tc := range routes {
		res, err := http.Get(ts.URL + tc.url)
		if err != nil {
			t.Fatalf("GET %s: %v", tc.url, err)
		}
		raw, _ := io.ReadAll(res.Body)
		res.Body.Close()
		html := string(raw)

		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET %s: expected 200, got %d", tc.url, res.StatusCode)
		}
		if !strings.HasPrefix(html, "<!doctype html>") {
			t.Fatalf("GET %s: missing doctype", tc.url)
		}
		if !strings.Contains(html, "<title>"+tc.title+"</title>") {
			t.Fatalf("GET %s: missing title %q", tc.url, tc.title)
		}
		if strings.Contains(html, "/@vite/client") {
			t.Fatalf("GET %s: unexpected dev client in production", tc.url)
		}

		matches := styleRe.FindAllStringSubmatch(html, -1)
		if len(matches) == 0 {
			t.Fatalf("GET %s: expected at least one stylesheet", tc.url)
		}

		var cssBuilder strings.Builder
		for _, m := range matches {
			href := m[1]
			cssRes, err := http.Get(ts.URL + href)
			if err != nil {
				t.Fatalf("GET %s: %v", href, err)
			}
			cssBody, _ := io.ReadAll(cssRes.Body)
			cssRes.Body.Close()
			if cssRes.StatusCode != http.StatusOK {
				t.Fatalf("GET %s: expected 200, got %d", href, cssRes.StatusCode)
			}
			cssBuilder.Write(cssBody)
		}

		pageCSS := cssBuilder.String()
		if !strings.Contains(pageCSS, tc.css) {
			t.Fatalf("GET %s: expected CSS to contain %q", tc.url, tc.css)
		}
		if !strings.Contains(pageCSS, "box-sizing:border-box") && !strings.Contains(pageCSS, "box-sizing: border-box") {
			t.Fatalf("GET %s: expected common.less styles", tc.url)
		}
		for _, other := range routes {
			if other.url != tc.url && strings.Contains(pageCSS, other.css) {
				t.Fatalf("GET %s: leaked styles %q from %s", tc.url, other.css, other.url)
			}
		}

		if tc.url == "/" {
			if !strings.Contains(html, `data-island="home-counter"`) {
				t.Fatalf("GET /: missing home-counter island")
			}
			if !strings.Contains(html, `<button type="button">Count: 0</button>`) {
				t.Fatalf("GET /: missing SSR button fallback")
			}
			if !strings.Contains(pageCSS, ".footer") {
				t.Fatalf("GET /: missing footer styles")
			}
			pm := propsRe.FindStringSubmatch(html)
			if len(pm) != 2 {
				t.Fatalf("GET /: missing island props script")
			}
			var props CounterProps
			if err := json.Unmarshal([]byte(pm[1]), &props); err != nil {
				t.Fatalf("GET /: invalid island props json %q: %v", pm[1], err)
			}
			if props.InitialCount != 0 {
				t.Fatalf("GET /: expected initialCount=0, got %d", props.InitialCount)
			}

			sm := scriptRe.FindStringSubmatch(html)
			if len(sm) != 2 {
				t.Fatalf("GET /: missing module script")
			}
			jsRes, err := http.Get(ts.URL + sm[1])
			if err != nil {
				t.Fatalf("GET %s: %v", sm[1], err)
			}
			jsRes.Body.Close()
			if jsRes.StatusCode != http.StatusOK {
				t.Fatalf("GET %s: expected 200, got %d", sm[1], jsRes.StatusCode)
			}
		} else {
			if strings.Contains(html, "data-island=") {
				t.Fatalf("GET %s: static page should not have islands", tc.url)
			}
			if scriptRe.MatchString(html) {
				t.Fatalf("GET %s: static page should not emit client script in production", tc.url)
			}
		}
	}
}

func BenchmarkHomePage(b *testing.B) {
	clientDir := filepath.Join("..", "..", "dist", "client")
	handler, err := NewHandler(Config{
		IsProduction: true,
		ClientDir:    clientDir,
	})
	if err != nil {
		b.Fatalf("NewHandler failed: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	b.ReportAllocs()
	b.ResetTimer()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				b.Fatalf("unexpected status: %d", rec.Code)
			}
		}
	})
}
