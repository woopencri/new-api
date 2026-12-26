package service

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/QuantumNous/new-api/common"
)

var capHTTP = &http.Client{
	Timeout:       10 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Only the challenge and redeem endpoints are public. Never forward cookies,
// authorization, proxy headers or arbitrary client-controlled paths.
func CapChallengeRequest(ctx context.Context, siteURL string, redeem bool, clientIP, userAgent, origin string, body io.Reader) (*http.Response, error) {
	path := "/challenge?action=register"
	if redeem {
		path = "/redeem"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, siteURL+path, body)
	if err != nil {
		return nil, err
	}
	if redeem {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("X-Real-IP", clientIP)
	req.Header.Set("User-Agent", userAgent)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	return capHTTP.Do(req)
}

// VerifyRegistrationCap consumes a single-use token for this registration site.
// Use a stable pseudonym for account observation without sending the email.
func VerifyRegistrationCap(ctx context.Context, cfg common.CapSettings, token, clientIP, identity string) (bool, error) {
	if token == "" || len(token) > 2048 || !cfg.Enabled || cfg.SiteURL == "" || cfg.SecretKey == "" {
		return false, nil
	}
	payload, err := common.Marshal(map[string]any{
		"secret":   cfg.SecretKey,
		"response": token,
		"remoteip": clientIP,
		"action":   "register",
		"account": map[string]string{
			"event": "signup",
			"id":    common.HmacSha256(identity, cfg.SecretKey),
		},
	})
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.SiteURL+"/siteverify", bytes.NewReader(payload))
	if err != nil {
		return false, err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := capHTTP.Do(req)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 && res.StatusCode < 500 {
		return false, nil
	}
	if res.StatusCode != http.StatusOK {
		return false, fmt.Errorf("Cap siteverify HTTP %d", res.StatusCode)
	}
	var result struct {
		Success bool   `json:"success"`
		Action  string `json:"action"`
		Account *struct {
			Verdict string `json:"verdict"`
		} `json:"account"`
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return false, err
	}
	if err := common.Unmarshal(data, &result); err != nil {
		return false, err
	}
	if !result.Success || result.Action != "register" {
		return false, nil
	}
	return result.Account == nil || result.Account.Verdict == "allow", nil
}
