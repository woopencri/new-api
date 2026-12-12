package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPopupNoticePublication(t *testing.T) {
	db := useFrontendOptionMigrationDB(t)
	previous := common.OptionMap
	common.OptionMap = map[string]string{"PopupNoticeVersion": "1"}
	t.Cleanup(func() { common.OptionMap = previous })
	require.NoError(t, db.Create(&Option{Key: "Notice", Value: "Existing"}).Error)
	loadOptionsFromDatabase()
	assert.Nil(t, CurrentPopupNotice())
	require.NoError(t, UpdateOption("PopupNoticeEnabled", "true"))
	first := CurrentPopupNotice()
	require.NotNil(t, first)
	assert.Equal(t, "Existing", first.Content)
	require.NoError(t, UpdateOption("Notice", "Existing"))
	require.NoError(t, UpdateOption("PopupNoticeEnabled", "false"))
	assert.Nil(t, CurrentPopupNotice())
	require.NoError(t, UpdateOption("PopupNoticeEnabled", "true"))
	assert.Equal(t, first, CurrentPopupNotice())

	require.NoError(t, UpdateOption("Notice", "Maintenance"))
	updated := CurrentPopupNotice()
	require.NotNil(t, updated)
	assert.Equal(t, "Maintenance", updated.Content)
	assert.Greater(t, updated.Version, first.Version)
	require.NoError(t, UpdateOption("Notice", "Existing"))
	assert.Greater(t, CurrentPopupNotice().Version, updated.Version)

	require.NoError(t, UpdateOptionsBulk(map[string]string{
		"PopupNoticeSync": "false", "PopupNoticeContent": "Private",
	}))
	custom := CurrentPopupNotice()
	require.NotNil(t, custom)
	assert.Equal(t, "Private", custom.Content)
	assert.Equal(t, "Existing", common.OptionMap["Notice"])
	require.NoError(t, UpdateOption("Notice", "Public"))
	assert.Equal(t, custom, CurrentPopupNotice())
	common.OptionMap = map[string]string{}
	loadOptionsFromDatabase()
	assert.Equal(t, custom, CurrentPopupNotice())
	require.NoError(t, UpdateOption("PopupNoticeSync", "true"))
	assert.Equal(t, "Public", CurrentPopupNotice().Content)
	require.NoError(t, UpdateOption("PopupNoticeSync", "false"))
	assert.Equal(t, "Private", CurrentPopupNotice().Content)
	require.NoError(t, UpdateOption("PopupNoticeContent", " \n"))
	assert.Nil(t, CurrentPopupNotice())
}
