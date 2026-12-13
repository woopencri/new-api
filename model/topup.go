package model

import (
	"errors"
	"fmt"
	"math"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

type TopUp struct {
	Id               int     `json:"id"`
	UserId           int     `json:"user_id" gorm:"index"`
	Amount           int64   `json:"amount"`
	Money            float64 `json:"money"`
	TradeNo          string  `json:"trade_no" gorm:"unique;type:varchar(255);index"`
	PaymentMethod    string  `json:"payment_method" gorm:"type:varchar(50)"`
	PaymentProvider  string  `json:"payment_provider" gorm:"type:varchar(50);default:''"`
	CreateTime       int64   `json:"create_time"`
	CompleteTime     int64   `json:"complete_time"`
	Status           string  `json:"status"`
	InvoiceStatus    string  `json:"invoice_status,omitempty" gorm:"-"`
	InvoiceAvailable bool    `json:"invoice_available" gorm:"-"`
	InvoiceFeeAmount float64 `json:"invoice_fee_amount,omitempty" gorm:"-"`
	InvoiceFeeQuota  int     `json:"invoice_fee_quota,omitempty" gorm:"-"`
}

const (
	PaymentMethodStripe       = "stripe"
	PaymentMethodCreem        = "creem"
	PaymentMethodWaffo        = "waffo"
	PaymentMethodWaffoPancake = "waffo_pancake"
	PaymentMethodBalance      = "balance"
)

const (
	PaymentProviderEpay         = "epay"
	PaymentProviderStripe       = "stripe"
	PaymentProviderCreem        = "creem"
	PaymentProviderWaffo        = "waffo"
	PaymentProviderWaffoPancake = "waffo_pancake"
	PaymentProviderBalance      = "balance"
)

var (
	ErrPaymentMethodMismatch = errors.New("payment method mismatch")
	ErrTopUpNotFound         = errors.New("topup not found")
	ErrTopUpStatusInvalid    = errors.New("topup status invalid")
)

func (topUp *TopUp) Insert() error {
	var err error
	err = DB.Create(topUp).Error
	return err
}

func (topUp *TopUp) Update() error {
	var err error
	err = DB.Save(topUp).Error
	return err
}

func GetTopUpById(id int) *TopUp {
	var topUp *TopUp
	var err error
	err = DB.Where("id = ?", id).First(&topUp).Error
	if err != nil {
		return nil
	}
	return topUp
}

func GetTopUpByTradeNo(tradeNo string) *TopUp {
	var topUp *TopUp
	var err error
	err = DB.Where("trade_no = ?", tradeNo).First(&topUp).Error
	if err != nil {
		return nil
	}
	return topUp
}

func UpdatePendingTopUpStatus(tradeNo string, expectedPaymentProvider string, targetStatus string) error {
	if tradeNo == "" {
		return errors.New("未提供支付单号")
	}

	refCol := "`trade_no`"
	if common.UsingMainDatabase(common.DatabaseTypePostgreSQL) {
		refCol = `"trade_no"`
	}

	return DB.Transaction(func(tx *gorm.DB) error {
		topUp := &TopUp{}
		if err := lockForUpdate(tx).Where(refCol+" = ?", tradeNo).First(topUp).Error; err != nil {
			return ErrTopUpNotFound
		}
		if expectedPaymentProvider != "" && topUp.PaymentProvider != expectedPaymentProvider {
			return ErrPaymentMethodMismatch
		}
		if topUp.Status != common.TopUpStatusPending {
			return ErrTopUpStatusInvalid
		}

		topUp.Status = targetStatus
		return tx.Save(topUp).Error
	})
}

// topUpQueryWindowSeconds 限制充值记录查询的时间窗口（秒）。
const topUpQueryWindowSeconds int64 = 30 * 24 * 60 * 60

// topUpQueryCutoff 返回允许查询的最早 create_time（秒级 Unix 时间戳）。
func topUpQueryCutoff() int64 {
	return common.GetTimestamp() - topUpQueryWindowSeconds
}

func GetUserTopUps(userId int, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	// Start transaction
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	cutoff := topUpQueryCutoff()

	// Get total count within transaction
	err = tx.Model(&TopUp{}).Where("user_id = ? AND create_time >= ?", userId, cutoff).Count(&total).Error
	if err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	// Get paginated topups within same transaction
	err = tx.Where("user_id = ? AND create_time >= ?", userId, cutoff).Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error
	if err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	// Commit transaction
	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}

	return topups, total, nil
}

// GetAllTopUps 获取全平台的充值记录（管理员使用，不限制时间窗口）
func GetAllTopUps(pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	if err = tx.Model(&TopUp{}).Count(&total).Error; err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	if err = tx.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		return nil, 0, err
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}

	return topups, total, nil
}

// searchTopUpCountHardLimit 搜索充值记录时 COUNT 的安全上限，
// 防止对超大表执行无界 COUNT 触发 DoS。
const searchTopUpCountHardLimit = 10000

// SearchUserTopUps 按订单号搜索某用户的充值记录
func SearchUserTopUps(userId int, keyword string, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	query := tx.Model(&TopUp{}).Where("user_id = ? AND create_time >= ?", userId, topUpQueryCutoff())
	if keyword != "" {
		pattern, perr := sanitizeLikePattern(keyword)
		if perr != nil {
			tx.Rollback()
			return nil, 0, perr
		}
		query = query.Where("trade_no LIKE ? ESCAPE '!'", pattern)
	}

	if err = query.Limit(searchTopUpCountHardLimit).Count(&total).Error; err != nil {
		tx.Rollback()
		common.SysError("failed to count search topups: " + err.Error())
		return nil, 0, errors.New("搜索充值记录失败")
	}

	if err = query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		common.SysError("failed to search topups: " + err.Error())
		return nil, 0, errors.New("搜索充值记录失败")
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}
	return topups, total, nil
}

// SearchAllTopUps 按订单号搜索全平台充值记录（管理员使用，不限制时间窗口）
func SearchAllTopUps(keyword string, pageInfo *common.PageInfo) (topups []*TopUp, total int64, err error) {
	tx := DB.Begin()
	if tx.Error != nil {
		return nil, 0, tx.Error
	}
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	query := tx.Model(&TopUp{})
	if keyword != "" {
		pattern, perr := sanitizeLikePattern(keyword)
		if perr != nil {
			tx.Rollback()
			return nil, 0, perr
		}
		query = query.Where("trade_no LIKE ? ESCAPE '!'", pattern)
	}

	if err = query.Limit(searchTopUpCountHardLimit).Count(&total).Error; err != nil {
		tx.Rollback()
		common.SysError("failed to count search topups: " + err.Error())
		return nil, 0, errors.New("搜索充值记录失败")
	}

	if err = query.Order("id desc").Limit(pageInfo.GetPageSize()).Offset(pageInfo.GetStartIdx()).Find(&topups).Error; err != nil {
		tx.Rollback()
		common.SysError("failed to search topups: " + err.Error())
		return nil, 0, errors.New("搜索充值记录失败")
	}

	if err = tx.Commit().Error; err != nil {
		return nil, 0, err
	}
	return topups, total, nil
}

// Creem stores raw quota, Stripe credits the group-adjusted amount in Money,
// and other providers store wallet currency units in Amount.
func (order *TopUp) creditedQuota() (decimal.Decimal, error) {
	provider := order.PaymentProvider
	if provider == "" {
		provider = order.PaymentMethod
	}
	amount := decimal.NewFromInt(order.Amount)
	if provider == PaymentProviderCreem {
		return amount, nil
	}
	if provider == PaymentProviderStripe {
		if math.IsNaN(order.Money) || math.IsInf(order.Money, 0) {
			return decimal.Zero, errors.New("无效的充值金额")
		}
		amount = decimal.NewFromFloat(order.Money)
	}
	unit := common.QuotaPerUnit
	if unit <= 0 || math.IsNaN(unit) || math.IsInf(unit, 0) {
		return decimal.Zero, errors.New("无效的额度换算比例")
	}
	return amount.Mul(decimal.NewFromFloat(unit)), nil
}

type topUpPayment struct {
	provider       string // Empty only for manual completion.
	method         string
	stripeCustomer string
	creemEmail     string
}

// completeTopUp locks the order against retries and the user against concurrent
// payments before reading wallet history. A zero credit means an already paid order.
func completeTopUp(tradeNo string, payment topUpPayment) (*TopUp, int, error) {
	if tradeNo == "" {
		return nil, 0, errors.New("未提供支付单号")
	}
	var order TopUp
	var quota, reward int
	var user User
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("trade_no = ?", tradeNo).First(&order).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTopUpNotFound
			}
			return err
		}
		if payment.provider != "" && order.PaymentProvider != payment.provider {
			return ErrPaymentMethodMismatch
		}
		if order.Status == common.TopUpStatusSuccess {
			return nil
		}
		if order.Status != common.TopUpStatusPending {
			return ErrTopUpStatusInvalid
		}
		if order.UserId <= 0 || order.Amount <= 0 {
			return errors.New("无效的充值订单")
		}
		if err := lockForUpdate(tx).Select("id", "email", "inviter_id", "aff_rebate_count").First(&user, order.UserId).Error; err != nil {
			return err
		}
		credited, err := order.creditedQuota()
		if err != nil {
			return err
		}
		var clamp *common.QuotaClamp
		quota, clamp = common.QuotaFromDecimalChecked(credited.Truncate(0))
		if clamp != nil || quota <= 0 {
			return errors.New("无效的充值额度")
		}

		if payment.method != "" {
			order.PaymentMethod = payment.method
		}
		order.CompleteTime = common.GetTimestamp()
		order.Status = common.TopUpStatusSuccess
		if err := tx.Save(&order).Error; err != nil {
			return err
		}
		updates := map[string]any{"quota": gorm.Expr("quota + ?", quota)}
		if payment.provider == PaymentProviderStripe {
			updates["stripe_customer"] = payment.stripeCustomer
		}
		if payment.creemEmail != "" && user.Email == "" {
			updates["email"] = payment.creemEmail
		}
		if user.InviterId > 0 && user.InviterId != user.Id && operation_setting.IsPaymentComplianceConfirmed() {
			reward, err = settleTopUpReward(tx, &order, &user, quota)
			if err != nil {
				return err
			}
			updates["aff_pending_reward"] = false
			updates["aff_rebate_count"] = user.AffRebateCount + 1
		}
		return tx.Model(&User{}).Where("id = ?", user.Id).Updates(updates).Error
	})
	if err != nil {
		return nil, 0, err
	}
	if quota == 0 {
		return &order, 0, nil
	}
	if err := invalidateUserCache(order.UserId); err != nil {
		common.SysError("failed to invalidate top-up cache: " + err.Error())
	}
	if reward > 0 {
		RecordLog(user.InviterId, LogTypeSystem, fmt.Sprintf("邀请用户充值返利 %s", logger.LogQuota(reward)))
	}
	return &order, quota, nil
}

func settleTopUpReward(tx *gorm.DB, order *TopUp, user *User, quota int) (int, error) {
	// Historical counts include redemption codes. Only successful wallet orders
	// qualify, and subscription purchases have Amount == 0. Do not use the 30-day UI window.
	var previous TopUp
	if err := tx.Select("id").Where("user_id = ? AND status = ? AND amount > 0 AND id <> ?",
		user.Id, common.TopUpStatusSuccess, order.Id).Limit(1).Find(&previous).Error; err != nil {
		return 0, err
	}
	first, repeat := operation_setting.AffiliateRewardPercents()
	percent := repeat
	if previous.Id == 0 {
		percent = first
	}
	if math.IsNaN(percent) || percent < 0 || percent > 100 {
		return 0, errors.New("无效的邀请奖励比例")
	}
	reward, clamp := common.QuotaFromDecimalChecked(decimal.NewFromInt(int64(quota)).Mul(decimal.NewFromFloat(percent)).Shift(-2))
	if clamp != nil {
		return 0, clamp
	}
	updates := map[string]any{}
	// Keep existing referrals counted once, including users who previously redeemed a code.
	if user.AffRebateCount == 0 {
		updates["aff_count"] = gorm.Expr("aff_count + 1")
	}
	if reward > 0 {
		updates["aff_quota"] = gorm.Expr("aff_quota + ?", reward)
		updates["aff_history"] = gorm.Expr("aff_history + ?", reward)
	}
	if len(updates) == 0 {
		return 0, nil
	}
	result := tx.Model(&User{}).Where("id = ?", user.InviterId).Updates(updates)
	if result.Error != nil || result.RowsAffected == 0 {
		// A deleted inviter must not prevent a wallet top-up.
		return 0, result.Error
	}
	return reward, nil
}

func Recharge(referenceId string, customerId string, callerIp string) error {
	order, quota, err := completeTopUp(referenceId, topUpPayment{provider: PaymentProviderStripe, stripeCustomer: customerId})
	if err != nil || quota == 0 {
		return err
	}
	RecordTopupLog(order.UserId, fmt.Sprintf("使用在线充值成功，充值金额: %v，支付金额：%d", logger.FormatQuota(quota), order.Amount), callerIp, order.PaymentMethod, PaymentMethodStripe)
	return nil
}

func RechargeEpay(tradeNo, method, callerIp string) error {
	order, quota, err := completeTopUp(tradeNo, topUpPayment{provider: PaymentProviderEpay, method: method})
	if err != nil || quota == 0 {
		return err
	}
	RecordTopupLog(order.UserId, fmt.Sprintf("使用在线充值成功，充值金额: %v，支付金额：%f", logger.LogQuota(quota), order.Money), callerIp, order.PaymentMethod, PaymentProviderEpay)
	return nil
}

func ManualCompleteTopUp(tradeNo string, callerIp string) error {
	order, quota, err := completeTopUp(tradeNo, topUpPayment{})
	if err != nil || quota == 0 {
		return err
	}
	RecordTopupLog(order.UserId, fmt.Sprintf("管理员补单成功，充值金额: %v，支付金额：%f", logger.FormatQuota(quota), order.Money), callerIp, order.PaymentMethod, "admin")
	return nil
}

func RechargeCreem(referenceId string, customerEmail string, customerName string, callerIp string) error {
	order, quota, err := completeTopUp(referenceId, topUpPayment{provider: PaymentProviderCreem, creemEmail: customerEmail})
	if err != nil || quota == 0 {
		return err
	}
	RecordTopupLog(order.UserId, fmt.Sprintf("使用Creem充值成功，充值额度: %v，支付金额：%.2f", quota, order.Money), callerIp, order.PaymentMethod, PaymentMethodCreem)
	return nil
}

func RechargeWaffo(tradeNo string, callerIp string) error {
	order, quota, err := completeTopUp(tradeNo, topUpPayment{provider: PaymentProviderWaffo})
	if err != nil || quota == 0 {
		return err
	}
	RecordTopupLog(order.UserId, fmt.Sprintf("Waffo充值成功，充值额度: %v，支付金额: %.2f", logger.FormatQuota(quota), order.Money), callerIp, order.PaymentMethod, PaymentMethodWaffo)
	return nil
}

func RechargeWaffoPancake(tradeNo string) error {
	order, quota, err := completeTopUp(tradeNo, topUpPayment{provider: PaymentProviderWaffoPancake})
	if err != nil || quota == 0 {
		return err
	}
	RecordLog(order.UserId, LogTypeTopup, fmt.Sprintf("Waffo Pancake充值成功，充值额度: %v，支付金额: %.2f", logger.FormatQuota(quota), order.Money))
	return nil
}
