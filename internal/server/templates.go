package server

import (
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"html/template"
	"io/fs"
	"os"
	"sync"
)

//go:embed templates/*.html
var embeddedTemplates embed.FS

var templateFuncs = template.FuncMap{
	"jsonProps": func(v any) (template.JS, error) {
		b, err := json.Marshal(v)
		if err != nil {
			return "", err
		}
		return template.JS(b), nil
	},
}

type SEO struct {
	Title       string
	Description string
	Canonical   string
}

type PageView struct {
	SEO    SEO
	Assets PageAssets
	IsDev  bool
	Data   any
}

type Renderer struct {
	isProduction bool
	templateDir  string
	templates    map[string]*template.Template
	bufPool      sync.Pool
}

func NewRenderer(isProduction bool, templateDir string, pageNames []string) (*Renderer, error) {
	r := &Renderer{
		isProduction: isProduction,
		templateDir:  templateDir,
		templates:    make(map[string]*template.Template, len(pageNames)),
		bufPool: sync.Pool{
			New: func() any {
				return bytes.NewBuffer(make([]byte, 0, 4096))
			},
		},
	}

	if isProduction {
		for _, name := range pageNames {
			tmpl, err := parsePageTemplate(embeddedTemplates, "templates", name)
			if err != nil {
				return nil, err
			}
			r.templates[name] = tmpl
		}
	}

	return r, nil
}

func (r *Renderer) Render(page string, view PageView) ([]byte, error) {
	var tmpl *template.Template
	if r.isProduction {
		var ok bool
		tmpl, ok = r.templates[page]
		if !ok {
			return nil, fmt.Errorf("unknown page template %q", page)
		}
	} else {
		var err error
		if r.templateDir != "" {
			tmpl, err = parsePageTemplate(os.DirFS(r.templateDir), ".", page)
		} else {
			tmpl, err = parsePageTemplate(embeddedTemplates, "templates", page)
		}
		if err != nil {
			return nil, err
		}
	}

	buf := r.bufPool.Get().(*bytes.Buffer)
	buf.Reset()
	defer r.bufPool.Put(buf)

	if err := tmpl.ExecuteTemplate(buf, "layout", view); err != nil {
		return nil, err
	}

	out := make([]byte, buf.Len())
	copy(out, buf.Bytes())
	return out, nil
}

func parsePageTemplate(fsys fs.FS, dir, page string) (*template.Template, error) {
	files := []string{
		dir + "/layout.html",
		dir + "/partials.html",
		dir + "/" + page + ".html",
	}
	tmpl, err := template.New("layout").Funcs(templateFuncs).ParseFS(fsys, files...)
	if err != nil {
		return nil, fmt.Errorf("parse template %q: %w", page, err)
	}
	return tmpl, nil
}
