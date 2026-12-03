package server

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

type ManifestEntry struct {
	File    string   `json:"file"`
	CSS     []string `json:"css"`
	Imports []string `json:"imports"`
}

type PageSpec struct {
	Entry      string
	EmitScript bool
}

type PageAssets struct {
	Script string
	Styles []string
}

var DefaultPages = map[string]PageSpec{
	"home":  {Entry: "/src/pages/home/client.tsx", EmitScript: true},
	"about": {Entry: "/src/pages/about/client.tsx", EmitScript: false},
}

func LoadProductionAssets(manifestPath string, pages map[string]PageSpec) (map[string]PageAssets, error) {
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		return nil, fmt.Errorf("read client manifest %s: %w", manifestPath, err)
	}

	var manifest map[string]ManifestEntry
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return nil, fmt.Errorf("parse client manifest %s: %w", manifestPath, err)
	}

	result := make(map[string]PageAssets, len(pages))
	for name, spec := range pages {
		assets, err := resolvePageAssets(manifest, spec)
		if err != nil {
			return nil, fmt.Errorf("resolve assets for page %q: %w", name, err)
		}
		result[name] = assets
	}
	return result, nil
}

func LoadDevAssets(pages map[string]PageSpec) map[string]PageAssets {
	result := make(map[string]PageAssets, len(pages))
	for name, spec := range pages {
		// In development, Vite injects page CSS via the module script entry.
		result[name] = PageAssets{Script: spec.Entry}
	}
	return result
}

func resolvePageAssets(manifest map[string]ManifestEntry, spec PageSpec) (PageAssets, error) {
	key := strings.TrimPrefix(spec.Entry, "/")
	entry, ok := manifest[key]
	if !ok {
		return PageAssets{}, fmt.Errorf("client manifest missing entry %q", spec.Entry)
	}

	visited := make(map[string]struct{})
	seenCSS := make(map[string]struct{})
	var styles []string

	var collect func(name string) error
	collect = func(name string) error {
		if _, done := visited[name]; done {
			return nil
		}
		visited[name] = struct{}{}

		chunk, exists := manifest[name]
		if !exists {
			return fmt.Errorf("client manifest missing dependency %q", name)
		}
		for _, dep := range chunk.Imports {
			if err := collect(dep); err != nil {
				return err
			}
		}
		for _, css := range chunk.CSS {
			href := "/" + css
			if _, exists := seenCSS[href]; !exists {
				seenCSS[href] = struct{}{}
				styles = append(styles, href)
			}
		}
		return nil
	}

	if err := collect(key); err != nil {
		return PageAssets{}, err
	}

	var script string
	if spec.EmitScript && entry.File != "" {
		script = "/" + entry.File
	}

	return PageAssets{
		Script: script,
		Styles: styles,
	}, nil
}
