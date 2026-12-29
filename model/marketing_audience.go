package model

import (
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const MaxMarketingAudience = 10_000

type MarketingMember struct {
	UserID   int    `json:"user_id"`
	Username string `json:"username"`
	Email    string `json:"email"`
}

func ListMarketingAudience(id int, search string, page *common.PageInfo) error {
	var campaign MarketingCode
	if err := DB.Select("audience_size").First(&campaign, id).Error; err != nil {
		return err
	}
	query := DB.Model(&MarketingCodeUser{}).
		Joins("LEFT JOIN users ON users.id = marketing_code_users.user_id AND users.deleted_at IS NULL").
		Where("marketing_code_users.campaign_id = ?", id)
	page.SetTotal(campaign.AudienceSize)
	if search = strings.TrimSpace(search); search != "" {
		if uid, err := strconv.Atoi(search); err == nil {
			query = query.Where("marketing_code_users.user_id = ?", uid)
		} else {
			query = query.Where("LOWER(users.email) = ? OR users.username = ?", NormalizeEmail(search), search)
		}
		var total int64
		if err := query.Count(&total).Error; err != nil {
			return err
		}
		page.SetTotal(int(total))
	}
	rows := make([]MarketingMember, 0, page.PageSize)
	if err := query.Select("marketing_code_users.user_id, users.username, users.email").
		Order("marketing_code_users.user_id ASC").Offset(page.GetStartIdx()).Limit(page.PageSize).Scan(&rows).Error; err != nil {
		return err
	}
	page.SetItems(rows)
	return nil
}

type MarketingAudienceChange struct {
	Action   string   `json:"action"`
	Audience []string `json:"audience"`
}

type MarketingAudienceResult struct {
	Changed      int `json:"changed"`
	AudienceSize int `json:"audience_size"`
}

// Serialize edits on the campaign, leaving email resolution outside the lock.
// Only insert missing IDs, since MySQL reports affected rows differently on upsert.
func UpdateMarketingAudience(id int, input MarketingAudienceChange) (MarketingAudienceResult, error) {
	var result MarketingAudienceResult
	if id <= 0 || (input.Action != "add" && input.Action != "remove" && input.Action != "restrict" && input.Action != "public") {
		return result, ErrMarketingInvalid
	}
	public := input.Action == "public"
	if public != (len(input.Audience) == 0) || len(input.Audience) > MaxMarketingAudience {
		return result, ErrMarketingAudience
	}
	remove := input.Action == "remove"
	ids, err := marketingAudienceIDs(input.Audience, !remove)
	if err != nil {
		return result, err
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		var campaign MarketingCode
		if err := lockForUpdate(tx).First(&campaign, id).Error; err != nil {
			return err
		}
		// A public campaign requires an explicit switch to whitelist-only access.
		if campaign.AllUsers != (input.Action == "restrict") {
			return ErrMarketingInvalid
		}
		size := campaign.AudienceSize
		if public {
			if err := tx.Where("campaign_id = ?", id).Delete(&MarketingCodeUser{}).Error; err != nil {
				return err
			}
			size = 0
		}
		for chunk := range slices.Chunk(ids, 400) {
			if remove {
				deleted := tx.Where("campaign_id = ? AND user_id IN ?", id, chunk).Delete(&MarketingCodeUser{})
				if deleted.Error != nil {
					return deleted.Error
				}
				size -= int(deleted.RowsAffected)
				continue
			}
			var existing []int
			if err := tx.Model(&MarketingCodeUser{}).Where("campaign_id = ? AND user_id IN ?", id, chunk).Pluck("user_id", &existing).Error; err != nil {
				return err
			}
			size += len(chunk) - len(existing)
			if size > MaxMarketingAudience {
				return ErrMarketingAudience
			}
			present := make(map[int]bool, len(existing))
			for _, uid := range existing {
				present[uid] = true
			}
			added := make([]MarketingCodeUser, 0, len(chunk)-len(existing))
			for _, uid := range chunk {
				if !present[uid] {
					added = append(added, MarketingCodeUser{CampaignID: id, UserID: uid})
				}
			}
			if len(added) == 0 {
				continue
			}
			if err := tx.Create(&added).Error; err != nil {
				return err
			}
		}
		result.AudienceSize = size
		result.Changed = size - campaign.AudienceSize
		if remove || public {
			result.Changed = -result.Changed
		}
		if result.Changed == 0 && !public {
			return nil
		}
		updated := tx.Model(&MarketingCode{}).Where("id = ? AND audience_version = ?", id, campaign.AudienceVersion).
			Updates(map[string]any{"all_users": public, "audience_size": size, "audience_version": gorm.Expr("audience_version + 1")})
		if updated.Error != nil {
			return updated.Error
		}
		if updated.RowsAffected != 1 {
			return ErrMarketingInvalid
		}
		return nil
	})
	if err != nil {
		return MarketingAudienceResult{}, err
	}
	return result, nil
}
