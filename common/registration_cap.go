package common

import (
	"net/url"
	"strings"
)

// The complete configuration is stored in one sensitive option. Publish a
// single snapshot so a concurrent key rotation cannot mix sites and secrets.
const RegistrationCapOption = "RegistrationCapSecret"

type CapSettings struct {
	Enabled   bool   `json:"enabled"`
	SiteURL   string `json:"site_url"`
	SecretKey string `json:"secret_key"`
}

func (cfg *CapSettings) Normalize() bool {
	cfg.SiteURL = strings.TrimRight(strings.TrimSpace(cfg.SiteURL), "/")
	cfg.SecretKey = strings.TrimSpace(cfg.SecretKey)
	if cfg.SiteURL == "" {
		return !cfg.Enabled && cfg.SecretKey == ""
	}
	u, err := url.Parse(cfg.SiteURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
		u.User != nil || u.Path == "" || strings.ContainsAny(cfg.SiteURL, "?#\\") ||
		u.RawPath != "" || strings.Contains(u.Path, "//") || strings.Contains(u.Path, "%") {
		return false
	}
	for _, part := range strings.Split(u.Path, "/") {
		if part == "." || part == ".." {
			return false
		}
	}
	return cfg.SecretKey != ""
}

// Use the process defaults until the first explicit dashboard save.
func RegistrationCapSettings() CapSettings {
	OptionMapRWMutex.RLock()
	raw, ok := OptionMap[RegistrationCapOption]
	OptionMapRWMutex.RUnlock()
	if !ok {
		return capDefaults
	}
	var cfg CapSettings
	if UnmarshalJsonStr(raw, &cfg) != nil || !cfg.Normalize() {
		// A damaged setting must not silently remove the registration check.
		return CapSettings{Enabled: true}
	}
	return cfg
}
