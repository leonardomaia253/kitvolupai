package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed frontend/dist templates/*.html
var assets embed.FS

type shortLink struct {
	Code   string `json:"code"`
	URL    string `json:"url"`
	Clicks int    `json:"clicks"`
	Owner  string `json:"-"`
}

var links = struct {
	sync.Mutex
	items map[string]*shortLink
}{items: make(map[string]*shortLink)}
var requestLimits = struct {
	sync.Mutex
	hits map[string][]time.Time
}{hits: make(map[string][]time.Time)}
var lastLimitCleanup time.Time

func sameOriginRequest(r *http.Request) bool {
	if strings.EqualFold(r.Header.Get("Sec-Fetch-Site"), "cross-site") {
		return false
	}
	if origin := r.Header.Get("Origin"); origin != "" {
		u, err := url.Parse(origin)
		return err == nil && u.Host == r.Host && (u.Scheme == "http" || u.Scheme == "https")
	}
	return true
}

func clientKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	return host
}

func allowRequest(w http.ResponseWriter, r *http.Request, kind string, max int, window time.Duration) bool {
	now, key := time.Now(), kind+":"+clientKey(r)
	requestLimits.Lock()
	defer requestLimits.Unlock()
	if len(requestLimits.hits) >= 10000 || now.Sub(lastLimitCleanup) >= time.Minute {
		for k, values := range requestLimits.hits {
			if len(values) == 0 || now.Sub(values[len(values)-1]) >= window {
				delete(requestLimits.hits, k)
			}
		}
		lastLimitCleanup = now
	}
	if _, exists := requestLimits.hits[key]; !exists && len(requestLimits.hits) >= 10000 {
		http.Error(w, "Serviço temporariamente ocupado.", http.StatusServiceUnavailable)
		return false
	}
	hits := requestLimits.hits[key]
	kept := hits[:0]
	for _, at := range hits {
		if now.Sub(at) < window {
			kept = append(kept, at)
		}
	}
	if len(kept) >= max {
		w.Header().Set("Retry-After", strconv.Itoa(int(window.Seconds())))
		http.Error(w, "Limite de consultas atingido. Tente novamente mais tarde.", http.StatusTooManyRequests)
		requestLimits.hits[key] = kept
		return false
	}
	requestLimits.hits[key] = append(kept, now)
	if len(requestLimits.hits) > 10000 {
		for k, values := range requestLimits.hits {
			if len(values) == 0 || now.Sub(values[len(values)-1]) >= window {
				delete(requestLimits.hits, k)
			}
		}
	}
	return true
}

func linkOwner(w http.ResponseWriter, r *http.Request) string {
	if cookie, err := r.Cookie("kit_owner"); err == nil && len(cookie.Value) == 24 {
		if _, err := base64.RawURLEncoding.DecodeString(cookie.Value); err == nil {
			return cookie.Value
		}
	}
	buf := make([]byte, 18)
	if _, err := rand.Read(buf); err != nil {
		return ""
	}
	owner := base64.RawURLEncoding.EncodeToString(buf)
	secure := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
	http.SetCookie(w, &http.Cookie{Name: "kit_owner", Value: owner, Path: "/api/links", HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode, MaxAge: 60 * 60 * 24 * 365})
	return owner
}

type LineItem struct {
	Description string
	Quantity    int
	UnitPrice   float64
	Total       float64
}

type Proposal struct {
	Number, Date, ValidUntil, Seller, SellerEmail, Client, ClientEmail string
	Title, Summary, Terms, Currency                                    string
	Items                                                              []LineItem
	Subtotal, Discount, Tax, GrandTotal                                float64
}

type PageData struct {
	Proposal Proposal
	Error    string
}

func main() {
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	site, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatalf("Astro dist não encontrado; execute pnpm run build: %v", err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServer(http.FS(site)))
	mux.HandleFunc("GET /api/cnpj/", lookupCNPJ)
	mux.HandleFunc("GET /api/links", listLinks)
	mux.HandleFunc("POST /api/links", createShortLink)
	mux.HandleFunc("GET /r/{code}", confirmShortLink)
	mux.HandleFunc("GET /r/{code}/open", redirectShortLink)
	mux.HandleFunc("POST /proposta", createProposal)

	server := &http.Server{
		Addr:              addr,
		Handler:           securityHeaders(mux),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Printf("Volup AI — Kit Comercial ouvindo em %s", addr)
	log.Fatal(server.ListenAndServe())
}

func listLinks(w http.ResponseWriter, r *http.Request) {
	owner := linkOwner(w, r)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Add("Vary", "Cookie")
	links.Lock()
	defer links.Unlock()
	items := make([]shortLink, 0, len(links.items))
	for _, item := range links.items {
		if item.Owner == owner {
			items = append(items, *item)
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(items)
}

func createShortLink(w http.ResponseWriter, r *http.Request) {
	if !sameOriginRequest(r) {
		http.Error(w, "Origem da requisição inválida.", http.StatusForbidden)
		return
	}
	if !allowRequest(w, r, "links", 20, time.Hour) {
		return
	}
	if r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "Envie JSON com Content-Type application/json.", http.StatusUnsupportedMediaType)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	var payload struct {
		URL string `json:"url"`
	}
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&payload); err != nil {
		http.Error(w, "Envie uma URL válida.", http.StatusBadRequest)
		return
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		http.Error(w, "Corpo JSON inválido.", http.StatusBadRequest)
		return
	}
	payload.URL = strings.TrimSpace(payload.URL)
	if len(payload.URL) > 2048 {
		http.Error(w, "A URL deve ter no máximo 2.048 caracteres.", http.StatusBadRequest)
		return
	}
	u, err := url.ParseRequestURI(strings.TrimSpace(payload.URL))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil || u.Hostname() == "" {
		http.Error(w, "Use uma URL http ou https válida, sem credenciais embutidas.", http.StatusBadRequest)
		return
	}
	buf := make([]byte, 10)
	if _, err := rand.Read(buf); err != nil {
		http.Error(w, "Falha ao gerar link.", http.StatusInternalServerError)
		return
	}
	owner := linkOwner(w, r)
	item := &shortLink{Code: hex.EncodeToString(buf), URL: u.String(), Owner: owner}
	links.Lock()
	ownerCount := 0
	for _, existing := range links.items {
		if existing.Owner == owner {
			ownerCount++
		}
	}
	if ownerCount >= 1000 || len(links.items) >= 10000 {
		links.Unlock()
		http.Error(w, "Limite de links atingido.", http.StatusTooManyRequests)
		return
	}
	links.items[item.Code] = item
	links.Unlock()
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(item)
}

func confirmShortLink(w http.ResponseWriter, r *http.Request) {
	links.Lock()
	item := links.items[r.PathValue("code")]
	links.Unlock()
	if item == nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := template.Must(template.ParseFS(assets, "templates/redirect.html")).Execute(w, item); err != nil {
		log.Printf("redirect page: %v", err)
	}
}

func redirectShortLink(w http.ResponseWriter, r *http.Request) {
	links.Lock()
	item := links.items[r.PathValue("code")]
	if item != nil {
		item.Clicks++
	}
	links.Unlock()
	if item == nil {
		http.NotFound(w, r)
		return
	}
	http.Redirect(w, r, item.URL, http.StatusFound)
}

func lookupCNPJ(w http.ResponseWriter, r *http.Request) {
	if !allowRequest(w, r, "cnpj", 30, time.Hour) {
		return
	}
	cnpj := strings.TrimPrefix(r.URL.Path, "/api/cnpj/")
	cnpj = strings.ToUpper(strings.TrimSpace(cnpj))
	if len(cnpj) != 14 {
		http.Error(w, "CNPJ deve conter 14 caracteres.", http.StatusBadRequest)
		return
	}
	for _, c := range cnpj {
		if !(c >= '0' && c <= '9' || c >= 'A' && c <= 'Z') {
			http.Error(w, "CNPJ inválido.", http.StatusBadRequest)
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://brasilapi.com.br/api/cnpj/v1/"+cnpj, nil)
	if err != nil {
		http.Error(w, "Falha ao preparar consulta.", http.StatusInternalServerError)
		return
	}
	client := &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) >= 3 || req.URL.Scheme != "https" || !strings.EqualFold(req.URL.Hostname(), "brasilapi.com.br") {
			return http.ErrUseLastResponse
		}
		return nil
	}}
	resp, err := client.Do(req)
	if err != nil {
		http.Error(w, "Não foi possível consultar a BrasilAPI agora.", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		http.Error(w, "CNPJ não encontrado ou serviço temporariamente indisponível.", http.StatusBadGateway)
		return
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, (1<<20)+1))
	if err != nil || len(body) > 1<<20 || !json.Valid(body) {
		http.Error(w, "Resposta inválida do serviço de consulta.", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if r.TLS != nil {
			w.Header().Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		next.ServeHTTP(w, r)
	})
}

func createProposal(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Método não permitido.", http.StatusMethodNotAllowed)
		return
	}
	if r.Header.Get("Content-Type") != "application/x-www-form-urlencoded" && !strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data;") {
		http.Error(w, "Formato de formulário inválido.", http.StatusUnsupportedMediaType)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := r.ParseForm(); err != nil {
		http.Error(w, "Não foi possível ler o formulário.", http.StatusBadRequest)
		return
	}
	p, err := parseProposal(r)
	if err != nil {
		w.WriteHeader(http.StatusUnprocessableEntity)
		render(w, "index.html", PageData{Proposal: p, Error: err.Error()})
		return
	}
	w.Header().Set("Content-Disposition", "inline; filename=proposta-"+p.Number+".html")
	render(w, "proposal.html", PageData{Proposal: p})
}

func parseProposal(r *http.Request) (Proposal, error) {
	get := func(key string) string { return strings.TrimSpace(r.FormValue(key)) }
	p := Proposal{
		Number:      fmt.Sprintf("PROP-%s-%04d", time.Now().Format("2006"), time.Now().UnixNano()%10000),
		Date:        time.Now().Format("2006-01-02"),
		ValidUntil:  get("valid_until"),
		Seller:      get("seller"),
		SellerEmail: get("seller_email"),
		Client:      get("client"),
		ClientEmail: get("client_email"),
		Title:       get("title"),
		Summary:     get("summary"),
		Terms:       get("terms"),
		Currency:    get("currency"),
	}
	if p.Currency == "" {
		p.Currency = "BRL"
	}
	if p.Client == "" || p.Seller == "" || p.Title == "" {
		return p, errors.New("Preencha o nome da empresa, o nome do cliente e o título da proposta.")
	}
	if _, err := time.Parse("2006-01-02", p.ValidUntil); err != nil {
		return p, errors.New("Informe uma data de validade válida para a proposta.")
	}
	if p.Currency != "BRL" && p.Currency != "USD" && p.Currency != "EUR" {
		return p, errors.New("Selecione uma moeda válida.")
	}
	for value, limit := range map[string]int{p.Seller: 120, p.Client: 120, p.Title: 160, p.SellerEmail: 160, p.ClientEmail: 160, p.Summary: 2000, p.Terms: 2000} {
		if len(value) > limit {
			return p, fmt.Errorf("Um dos campos excede o limite de %d caracteres.", limit)
		}
	}
	for _, address := range []string{p.SellerEmail, p.ClientEmail} {
		if address != "" {
			parsed, err := mail.ParseAddress(address)
			if err != nil || parsed.Address != address {
				return p, errors.New("Informe um endereço de e-mail válido.")
			}
		}
	}
	descriptions := r.Form["item_description"]
	quantities := r.Form["item_quantity"]
	prices := r.Form["item_price"]
	if len(descriptions) == 0 || len(descriptions) > 100 || len(quantities) != len(descriptions) || len(prices) != len(descriptions) {
		return p, errors.New("Adicione pelo menos um item à proposta.")
	}
	for i, description := range descriptions {
		description = strings.TrimSpace(description)
		quantity, errQ := strconv.Atoi(quantities[i])
		price, errP := strconv.ParseFloat(strings.ReplaceAll(strings.TrimSpace(prices[i]), ",", "."), 64)
		if description == "" || len(description) > 180 || errQ != nil || quantity < 1 || quantity > 1_000_000 || errP != nil || math.IsNaN(price) || math.IsInf(price, 0) || price < 0 || price > 1e12/float64(quantity) {
			return p, fmt.Errorf("Confira a descrição, quantidade e preço do item %d.", i+1)
		}
		lineTotal := roundMoney(float64(quantity) * price)
		p.Items = append(p.Items, LineItem{Description: description, Quantity: quantity, UnitPrice: price, Total: lineTotal})
		p.Subtotal += lineTotal
	}
	p.Subtotal = roundMoney(p.Subtotal)
	var err error
	p.Discount, err = parsePercent(get("discount"), "desconto")
	if err != nil {
		return p, err
	}
	p.Tax, err = parsePercent(get("tax"), "imposto")
	if err != nil {
		return p, err
	}
	p.GrandTotal = roundMoney(p.Subtotal * (1 - p.Discount/100) * (1 + p.Tax/100))
	return p, nil
}

func parsePercent(value, label string) (float64, error) {
	if value == "" {
		return 0, nil
	}
	n, err := strconv.ParseFloat(strings.ReplaceAll(value, ",", "."), 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) || n < 0 || n > 100 {
		return 0, fmt.Errorf("O percentual de %s deve estar entre 0 e 100.", label)
	}
	return n, nil
}

func roundMoney(n float64) float64 { return math.Round(n*100) / 100 }

func render(w http.ResponseWriter, name string, data PageData) {
	funcs := template.FuncMap{
		"date": func(value string) string {
			d, err := time.Parse("2006-01-02", value)
			if err != nil {
				return value
			}
			return d.Format("02/01/2006")
		},
		"money": func(currency string, value float64) string {
			formatted := strconv.FormatFloat(value, 'f', 2, 64)
			parts := strings.SplitN(formatted, ".", 2)
			integer := parts[0]
			for i := len(integer) - 3; i > 0; i -= 3 {
				integer = integer[:i] + "." + integer[i:]
			}
			return fmt.Sprintf("%s %s,%s", currency, integer, parts[1])
		},
		"percent":        func(value float64) string { return strconv.FormatFloat(value, 'f', -1, 64) },
		"discountAmount": func(subtotal, discount float64) float64 { return roundMoney(subtotal * discount / 100) },
		"taxAmount": func(subtotal, discount, tax float64) float64 {
			return roundMoney(subtotal * (1 - discount/100) * tax / 100)
		},
	}
	t, err := template.New(name).Funcs(funcs).ParseFS(assets, "templates/"+name)
	if err != nil {
		log.Printf("template: %v", err)
		http.Error(w, "Erro ao preparar a página.", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := t.Execute(w, data); err != nil {
		log.Printf("render: %v", err)
	}
}
