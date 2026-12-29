package model

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Campaign codes are shorter than the 32-character one-time keys. The wallet
// can dispatch ordinary redemptions without a campaign lookup.
var marketingCodePattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{4,31}$`)

var (
	ErrMarketingInvalid  = errors.New("invalid campaign settings")
	ErrMarketingAudience = errors.New("invalid or ambiguous campaign audience")
	ErrMarketingConflict = errors.New("campaign code already exists")
)

type MarketingCode struct {
	ID           int    `json:"id"`
	Name         string `json:"name" gorm:"size:100;not null"`
	Code         string `json:"code" gorm:"size:31;uniqueIndex;not null"`
	Quota        int    `json:"quota" gorm:"type:int;not null"`
	MaxClaims    int    `json:"max_claims"`
	Claimed      int    `json:"claimed"`
	AudienceSize int    `json:"audience_size"`
	// Legacy rows lack an explicit scope. Infer it from the size until the first edit.
	AudienceVersion int64          `json:"-" gorm:"not null;default:0"`
	AllUsers        bool           `json:"all_users"`
	DeletedAt       gorm.DeletedAt `json:"-"`
	Enabled         bool           `json:"enabled"`
	StartsAt        int64          `json:"starts_at"`
	ExpiresAt       int64          `json:"expires_at"`
	CreatedBy       int            `json:"created_by"`
	CreatedAt       int64          `json:"created_at"`
}

func (c *MarketingCode) AfterFind(_ *gorm.DB) error {
	if c.AudienceVersion == 0 {
		c.AllUsers = c.AudienceSize == 0
	}
	return nil
}

type MarketingCodeUser struct {
	CampaignID int `gorm:"primaryKey;autoIncrement:false"`
	UserID     int `gorm:"primaryKey;autoIncrement:false"`
}

type MarketingCodeRecord struct {
	ID         int   `json:"id" gorm:"index:idx_marketing_claim_order,priority:2"`
	CampaignID int   `json:"campaign_id" gorm:"uniqueIndex:idx_marketing_claim_user;index:idx_marketing_claim_order,priority:1;not null"`
	UserID     int   `json:"user_id" gorm:"uniqueIndex:idx_marketing_claim_user;not null"`
	Quota      int   `json:"quota"`
	CreatedAt  int64 `json:"created_at"`
}

type MarketingCodeInput struct {
	Name      string   `json:"name"`
	Code      string   `json:"code"`
	Quota     int      `json:"quota"`
	MaxClaims int      `json:"max_claims"`
	StartsAt  int64    `json:"starts_at"`
	ExpiresAt int64    `json:"expires_at"`
	AllUsers  bool     `json:"all_users"`
	Audience  []string `json:"audience"`
}

// Resolve addresses once, at import time. Membership is attached to the user
// ID and cannot be transferred by changing or re-registering an email address.
func marketingAudienceIDs(entries []string, validateIDs bool) ([]int, error) {
	ids := make(map[int]struct{})
	emails := make(map[string]int)
	for _, raw := range entries {
		v := NormalizeEmail(raw)
		if strings.Contains(v, "@") && len(v) <= 254 {
			emails[v] = 0
			continue
		}
		id, err := strconv.Atoi(v)
		if err != nil || id <= 0 {
			return nil, ErrMarketingAudience
		}
		ids[id] = struct{}{}
	}
	const batch = 500
	// Deleted accounts can still be removed by ID.
	if validateIDs {
		requested := make([]int, 0, len(ids))
		for id := range ids {
			requested = append(requested, id)
		}
		for chunk := range slices.Chunk(requested, batch) {
			var found []int
			if err := DB.Model(&User{}).Where("id IN ?", chunk).Pluck("id", &found).Error; err != nil {
				return nil, err
			}
			if len(found) != len(chunk) {
				return nil, ErrMarketingAudience
			}
		}
	}
	addresses := make([]string, 0, len(emails))
	for email := range emails {
		addresses = append(addresses, email)
	}
	for chunk := range slices.Chunk(addresses, batch) {
		var matches []struct {
			ID    int
			Email string
		}
		if err := DB.Model(&User{}).Select("id", "email").Where("LOWER(email) IN ?", chunk).Find(&matches).Error; err != nil {
			return nil, err
		}
		for _, u := range matches {
			email := NormalizeEmail(u.Email)
			if _, ok := emails[email]; !ok || emails[email] != 0 {
				return nil, ErrMarketingAudience
			}
			emails[email] = u.ID
		}
	}
	for _, id := range emails {
		if id == 0 {
			return nil, ErrMarketingAudience
		}
		ids[id] = struct{}{}
	}
	members := make([]int, 0, len(ids))
	for id := range ids {
		members = append(members, id)
	}
	return members, nil
}

func CreateMarketingCode(input MarketingCodeInput, adminID int) (*MarketingCode, error) {
	now := common.GetTimestamp()
	input.Name = strings.TrimSpace(input.Name)
	input.Code = strings.TrimSpace(input.Code)
	if input.Name == "" || utf8.RuneCountInString(input.Name) > 100 || !marketingCodePattern.MatchString(input.Code) ||
		input.Quota <= 0 || input.Quota > common.MaxQuota || input.MaxClaims <= 0 || input.MaxClaims > 1000000 ||
		input.StartsAt < 0 || input.ExpiresAt <= max(input.StartsAt, now) || input.ExpiresAt > 253402300799 {
		return nil, ErrMarketingInvalid
	}
	if input.AllUsers != (len(input.Audience) == 0) || len(input.Audience) > MaxMarketingAudience {
		return nil, ErrMarketingAudience
	}
	code := strings.ToUpper(input.Code)
	var count int64
	if err := DB.Unscoped().Model(&MarketingCode{}).Where("code = ?", code).Count(&count).Error; err != nil {
		return nil, err
	}
	if count > 0 {
		return nil, ErrMarketingConflict
	}
	// Imported legacy keys can be shorter than the generated UUIDs. Perform
	// this case-insensitive conflict check only at campaign creation.
	if err := DB.Unscoped().Model(&Redemption{}).Where("UPPER(?) = ?", clause.Column{Name: "key"}, code).Count(&count).Error; err != nil {
		return nil, err
	}
	if count > 0 {
		return nil, ErrMarketingConflict
	}
	ids, err := marketingAudienceIDs(input.Audience, true)
	if err != nil {
		return nil, err
	}
	campaign := &MarketingCode{
		Name: input.Name, Code: code, CreatedBy: adminID, Enabled: true,
		Quota: input.Quota, MaxClaims: input.MaxClaims, AudienceSize: len(ids), AudienceVersion: 1,
		StartsAt: input.StartsAt, ExpiresAt: input.ExpiresAt, AllUsers: input.AllUsers,
	}
	err = DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(campaign).Error; err != nil {
			return err
		}
		if len(ids) == 0 {
			return nil
		}
		members := make([]MarketingCodeUser, len(ids))
		for i, uid := range ids {
			members[i] = MarketingCodeUser{CampaignID: campaign.ID, UserID: uid}
		}
		return tx.CreateInBatches(members, 400).Error
	})
	if err != nil {
		return nil, err
	}
	return campaign, nil
}

func ListMarketingCodes(page *common.PageInfo) error {
	var total int64
	if err := DB.Model(&MarketingCode{}).Count(&total).Error; err != nil {
		return err
	}
	var rows []MarketingCode
	if err := DB.Order("id DESC").Offset(page.GetStartIdx()).Limit(page.PageSize).Find(&rows).Error; err != nil {
		return err
	}
	page.SetTotal(int(total))
	page.SetItems(rows)
	return nil
}

func ListMarketingClaims(id int, page *common.PageInfo) error {
	var campaign MarketingCode
	if err := DB.Unscoped().Select("claimed").First(&campaign, id).Error; err != nil {
		return err
	}
	var rows []MarketingCodeRecord
	if err := DB.Where("campaign_id = ?", id).Order("id DESC").Offset(page.GetStartIdx()).Limit(page.PageSize).Find(&rows).Error; err != nil {
		return err
	}
	page.SetTotal(campaign.Claimed)
	page.SetItems(rows)
	return nil
}

func SetMarketingCodeEnabled(id int, enabled bool) error {
	result := DB.Model(&MarketingCode{}).Where("id = ? AND enabled <> ?", id, enabled).Update("enabled", enabled)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

// Keep the code reserved and claims available for audit. Disable the code
// as well so pre-upgrade nodes cannot accept new claims.
func DeleteMarketingCode(id int) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		result := tx.Model(&MarketingCode{}).Where("id = ?", id).Updates(map[string]any{
			"enabled": false, "deleted_at": time.Now(),
		})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		return tx.Where("campaign_id = ?", id).Delete(&MarketingCodeUser{}).Error
	})
}

func redeemMarketingCode(code string, userID int) (int, error) {
	// Validate outside the transaction. The final update checks that the
	// whitelist has not changed since this lookup.
	var campaign MarketingCode
	if err := DB.Unscoped().Where("code = ?", strings.ToUpper(code)).Limit(1).Find(&campaign).Error; err != nil {
		return 0, err
	}
	if campaign.ID == 0 {
		return 0, gorm.ErrRecordNotFound
	}
	now := common.GetTimestamp()
	if campaign.DeletedAt.Valid || !campaign.Enabled || campaign.StartsAt > now || campaign.ExpiresAt <= now || campaign.Claimed >= campaign.MaxClaims || campaign.Quota <= 0 || campaign.Quota > common.MaxQuota {
		return 0, ErrRedeemFailed
	}
	if !campaign.AllUsers {
		var n int64
		if err := DB.Model(&MarketingCodeUser{}).Where("campaign_id = ? AND user_id = ?", campaign.ID, userID).Count(&n).Error; err != nil {
			return 0, err
		}
		if n == 0 {
			return 0, ErrRedeemFailed
		}
	}
	return creditMarketingClaim(campaign, userID)
}

// creditMarketingClaim verifies the campaign snapshot is still current before
// committing the credit. Conflicting edits roll back the record and balance.
func creditMarketingClaim(campaign MarketingCode, userID int) (int, error) {
	err := DB.Transaction(func(tx *gorm.DB) error {
		// Unique (campaign_id,user_id) rejects repeat claims across all nodes.
		claim := MarketingCodeRecord{CampaignID: campaign.ID, UserID: userID, Quota: campaign.Quota}
		if err := tx.Create(&claim).Error; err != nil {
			return err
		}
		result := tx.Model(&User{}).Where("id = ? AND status = ? AND quota <= ?", userID, common.UserStatusEnabled, common.MaxQuota-campaign.Quota).
			UpdateColumn("quota", gorm.Expr("quota + ?", campaign.Quota))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrRedeemFailed
		}
		// Reserve the shared slot last. A concurrent pause or exhausted campaign
		// rolls back both the wallet update and the claim.
		now := common.GetTimestamp()
		result = tx.Model(&MarketingCode{}).
			Where("id = ? AND enabled = ? AND audience_version = ?", campaign.ID, true, campaign.AudienceVersion).
			Where("starts_at <= ? AND expires_at > ? AND claimed < max_claims", now, now).
			UpdateColumn("claimed", gorm.Expr("claimed + 1"))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrRedeemFailed
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	if err := cacheIncrUserQuota(userID, int64(campaign.Quota)); err != nil {
		common.SysError(fmt.Sprintf("failed to update campaign quota cache for user %d: %v", userID, err))
		if err := invalidateUserCache(userID); err != nil {
			common.SysError(err.Error())
		}
	}
	RecordLog(userID, LogTypeTopup, fmt.Sprintf("通过营销兑换码充值 %s，活动ID %d", logger.LogQuota(campaign.Quota), campaign.ID))
	return campaign.Quota, nil
}
