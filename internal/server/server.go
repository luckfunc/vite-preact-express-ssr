package server

import (
	"fmt"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
)

type Config struct {
	IsProduction bool
	ClientDir    string
	TemplateDir  string
	ViteOrigin   string
}

type CounterProps struct {
	InitialCount int `json:"initialCount"`
}

type HomeData struct {
	InitialCount int
	CounterProps CounterProps
}

func NewHandler(cfg Config) (http.Handler, error) {
	pages := DefaultPages
	pageNames := make([]string, 0, len(pages))
	for name := range pages {
		pageNames = append(pageNames, name)
	}

	var assets map[string]PageAssets
	var err error
	if cfg.IsProduction {
		manifestPath := filepath.Join(cfg.ClientDir, ".vite", "manifest.json")
		assets, err = LoadProductionAssets(manifestPath, pages)
		if err != nil {
			return nil, err
		}
	} else {
		assets = LoadDevAssets(pages)
	}

	renderer, err := NewRenderer(cfg.IsProduction, cfg.TemplateDir, pageNames)
	if err != nil {
		return nil, err
	}

	var devProxy http.Handler
	if !cfg.IsProduction {
		target, err := url.Parse(cfg.ViteOrigin)
		if err != nil {
			return nil, fmt.Errorf("invalid vite origin %q: %w", cfg.ViteOrigin, err)
		}
		devProxy = httputil.NewSingleHostReverseProxy(target)
	}

	mux := http.NewServeMux()

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok"))
	})

	renderHTML := func(w http.ResponseWriter, page string, seo SEO, data any) {
		html, err := renderer.Render(page, PageView{
			SEO:    seo,
			Assets: assets[page],
			IsDev:  !cfg.IsProduction,
			Data:   data,
		})
		if err != nil {
			log.Printf("render %s error: %v", page, err)
			http.Error(w, "Internal server error", http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(html)
	}

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		renderHTML(
			w,
			"home",
			SEO{
				Title:       "Home Page",
				Description: "A multi-page Go SSR + Preact Islands demo.",
			},
			HomeData{
				InitialCount: 0,
				CounterProps: CounterProps{InitialCount: 0},
			},
		)
	})

	mux.HandleFunc("GET /about", func(w http.ResponseWriter, _ *http.Request) {
		renderHTML(
			w,
			"about",
			SEO{
				Title:       "About Us",
				Description: "About this Go SSR demo.",
			},
			nil,
		)
	})

	if cfg.IsProduction {
		mux.Handle("/", newStaticHandler(cfg.ClientDir))
	} else {
		mux.Handle("/", devProxy)
	}

	return mux, nil
}

func newStaticHandler(clientDir string) http.Handler {
	absRoot, err := filepath.Abs(clientDir)
	if err != nil {
		absRoot = clientDir
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "Not found", http.StatusNotFound)
			return
		}

		cleanPath := path.Clean("/" + r.URL.Path)
		if cleanPath == "/" || strings.HasPrefix(cleanPath, "/.vite/") {
			writeNotFound(w)
			return
		}

		filePath := filepath.Join(absRoot, filepath.FromSlash(strings.TrimPrefix(cleanPath, "/")))
		if !strings.HasPrefix(filePath, absRoot+string(os.PathSeparator)) {
			writeNotFound(w)
			return
		}

		info, err := os.Stat(filePath)
		if err != nil || info.IsDir() {
			writeNotFound(w)
			return
		}

		if strings.HasPrefix(cleanPath, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		http.ServeFile(w, r, filePath)
	})
}

func writeNotFound(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte("Not found"))
}
