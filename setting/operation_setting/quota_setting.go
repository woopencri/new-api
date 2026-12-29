package operation_setting

import (
	"errors"
	"math"
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/config"
)

const (
	AffFirstTopUpPercentOption  = "quota_setting.aff_first_topup_percent"
	AffRepeatTopUpPercentOption = "quota_setting.aff_repeat_topup_percent"
)

type QuotaSetting struct {
	AffFirstTopUpPercent      float64 `json:"aff_first_topup_percent"`
	AffRepeatTopUpPercent     float64 `json:"aff_repeat_topup_percent"`
	EnableFreeModelPreConsume bool    `json:"enable_free_model_pre_consume"` // 是否对免费模型启用预消耗
	WaiveZeroOutputCharge     bool    `json:"waive_zero_output_charge"`
}

// 默认配置
var quotaSetting = QuotaSetting{
	AffFirstTopUpPercent:      10,
	AffRepeatTopUpPercent:     5,
	EnableFreeModelPreConsume: true,
}

func init() {
	// 注册到全局配置管理器
	config.GlobalConfig.Register("quota_setting", &quotaSetting)
}

func GetQuotaSetting() *QuotaSetting {
	return &quotaSetting
}

func WaiveZeroOutputCharge() bool {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	return quotaSetting.WaiveZeroOutputCharge
}

func AffiliateRewardPercents() (first, repeat float64) {
	common.OptionMapRWMutex.RLock()
	defer common.OptionMapRWMutex.RUnlock()
	return quotaSetting.AffFirstTopUpPercent, quotaSetting.AffRepeatTopUpPercent
}

func ParseAffiliatePercent(value string) (float64, error) {
	rate, err := strconv.ParseFloat(value, 64)
	if err != nil || math.IsNaN(rate) || rate < 0 || rate > 100 {
		return 0, errors.New("邀请奖励比例必须在 0 到 100 之间")
	}
	return rate, nil
}
