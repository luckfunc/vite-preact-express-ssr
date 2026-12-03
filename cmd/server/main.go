package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"vite-preact-go-ssr/internal/server"
)

func main() {
	env := os.Getenv("APP_ENV")
	if env == "" {
		env = os.Getenv("NODE_ENV")
	}
	isProduction := env != "development"

	port := os.Getenv("PORT")
	if port == "" {
		port = "5173"
	}

	viteOrigin := os.Getenv("VITE_ORIGIN")
	if viteOrigin == "" {
		viteOrigin = "http://127.0.0.1:5174"
	}

	clientDir := os.Getenv("CLIENT_DIR")
	if clientDir == "" {
		clientDir = filepath.Join("dist", "client")
	}

	var templateDir string
	if !isProduction {
		templateDir = filepath.Join("internal", "server", "templates")
	}

	handler, err := server.NewHandler(server.Config{
		IsProduction: isProduction,
		ClientDir:    clientDir,
		TemplateDir:  templateDir,
		ViteOrigin:   viteOrigin,
	})
	if err != nil {
		log.Fatalf("failed to initialize server: %v", err)
	}

	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		log.Fatalf("failed to listen on port %s: %v", port, err)
	}

	httpServer := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	addr := ln.Addr().(*net.TCPAddr)
	fmt.Printf("Server listening on http://localhost:%d\n", addr.Port)

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(ctx)
	}()

	if err := httpServer.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("server error: %v", err)
	}
}
