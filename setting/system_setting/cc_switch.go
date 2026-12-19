package system_setting

import (
	"errors"
	"net"
	"net/url"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

const CCSwitchOption = "CCSwitchSettings"

// CCSwitchSettings is public via /api/status. Never store credentials here.
type CCSwitchSettings struct {
	NamePrefix string `json:"name_prefix"`
	BaseURL    string `json:"base_url"`
	IconURL    string `json:"icon_url"`
}

func ParseCCSwitchSettings(raw string) (CCSwitchSettings, error) {
	var settings CCSwitchSettings
	if err := common.UnmarshalJsonStr(raw, &settings); err != nil {
		return CCSwitchSettings{}, err
	}
	settings.NamePrefix = strings.TrimSpace(settings.NamePrefix)
	settings.BaseURL = strings.TrimSpace(settings.BaseURL)
	settings.IconURL = strings.TrimSpace(settings.IconURL)
	if settings.BaseURL != "" {
		u, err := url.Parse(settings.BaseURL)
		// CC Switch treats commas as separators between endpoints.
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" ||
			u.User != nil || strings.ContainsAny(settings.BaseURL, "?#, \\") {
			return CCSwitchSettings{}, errors.New("CC Switch API 地址必须是无凭据、查询参数或片段的单个 HTTP(S) 地址")
		}
	}
	if settings.IconURL != "" {
		u, err := url.Parse(settings.IconURL)
		if err != nil || u.Scheme != "https" || u.User != nil || strings.ContainsAny(settings.IconURL, " \\") {
			return CCSwitchSettings{}, errors.New("CC Switch 图标必须使用 HTTPS 地址")
		}
		host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
		if (u.Port() != "" && u.Port() != "443") || !strings.Contains(host, ".") || net.ParseIP(host) != nil ||
			strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") {
			return CCSwitchSettings{}, errors.New("CC Switch 图标必须使用公网域名和默认 HTTPS 端口")
		}
	}
	return settings, nil
}
