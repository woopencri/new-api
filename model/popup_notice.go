package model

import (
	"errors"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var noticeKeys = []string{"Notice", "PopupNoticeEnabled", "PopupNoticeSync", "PopupNoticeContent", "PopupNoticeVersion"}

type PopupNotice struct {
	Version int64  `json:"version"`
	Content string `json:"content"`
}

func isNoticeOption(key string) bool {
	return slices.Contains(noticeKeys, key)
}

func popupNoticeContent(options map[string]string) string {
	if options["PopupNoticeSync"] == "false" {
		return strings.TrimSpace(options["PopupNoticeContent"])
	}
	return strings.TrimSpace(options["Notice"])
}

// Compare the final content in the settings transaction. Changing visibility
// alone must not invalidate the version stored by browsers.
func versionNoticeOptions(tx *gorm.DB, updates map[string]string) (map[string]string, error) {
	if _, supplied := updates["PopupNoticeVersion"]; supplied {
		return nil, errors.New("popup notice version is read-only")
	}
	_, notice := updates["Notice"]
	_, sync := updates["PopupNoticeSync"]
	_, custom := updates["PopupNoticeContent"]
	if !notice && !sync && !custom {
		return updates, nil
	}
	var rows []Option
	if err := lockForUpdate(tx).Find(&rows, noticeKeys).Error; err != nil {
		return nil, err
	}
	options := map[string]string{"PopupNoticeVersion": "1"}
	for _, row := range rows {
		options[row.Key] = row.Value
	}
	previous := popupNoticeContent(options)
	maps.Copy(options, updates)
	if previous == popupNoticeContent(options) {
		return updates, nil
	}
	version, err := strconv.ParseInt(options["PopupNoticeVersion"], 10, 64)
	if err != nil {
		return nil, err
	}
	updates = maps.Clone(updates)
	updates["PopupNoticeVersion"] = strconv.FormatInt(version+1, 10)
	return updates, nil
}

// Publish the source, content and version together, also during periodic sync.
func publishNoticeOptions(values map[string]string) {
	common.OptionMapRWMutex.Lock()
	defer common.OptionMapRWMutex.Unlock()
	for _, key := range noticeKeys {
		if value, ok := values[key]; ok {
			common.OptionMap[key] = value
		}
	}
}

func CurrentPopupNotice() *PopupNotice {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	if common.OptionMap["PopupNoticeEnabled"] != "true" {
		return nil
	}
	content := popupNoticeContent(common.OptionMap)
	version, err := strconv.ParseInt(common.OptionMap["PopupNoticeVersion"], 10, 64)
	if content == "" || err != nil || version <= 0 {
		return nil
	}
	return &PopupNotice{Version: version, Content: content}
}
