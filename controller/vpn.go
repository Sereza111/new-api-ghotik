package controller

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
)

const (
	vpnSpendWindow  = 30 * 24 * time.Hour
	vpnThresholdUSD = 5.0
)

type vpnSpendRow struct {
	Quota int64 `gorm:"column:quota"`
}

type vpnBridgeResponse struct {
	OK      bool           `json:"ok"`
	State   string         `json:"state,omitempty"`
	Message string         `json:"message,omitempty"`
	Client  *vpnClientData `json:"client,omitempty"`
}

type vpnClientData struct {
	ExpiresAt    int64  `json:"expires_at,omitempty"`
	Subscription string `json:"subscription,omitempty"`
	Vless        string `json:"vless,omitempty"`
}

func GetVPNStatus(c *gin.Context) {
	status, err := buildVPNStatus(c.Request.Context(), c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccess(c, status)
}

func GetVPNConfig(c *gin.Context) {
	userID := c.GetInt("id")
	status, err := buildVPNStatus(c.Request.Context(), userID)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !status.Eligible {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "VPN доступен при расходах выше $5 за последние 30 дней", "data": status})
		return
	}
	response, err := callVPNBridge(c.Request.Context(), "config", userID)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !response.OK || response.Client == nil || response.Client.Vless == "" {
		common.ApiError(c, errors.New("VPN ещё не активирован"))
		return
	}
	common.ApiSuccess(c, gin.H{
		"vless":      response.Client.Vless,
		"expires_at": response.Client.ExpiresAt,
	})
}

func ActivateVPN(c *gin.Context) {
	userID := c.GetInt("id")
	status, err := buildVPNStatus(c.Request.Context(), userID)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !status.Eligible {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "message": "VPN доступен при расходах выше $5 за последние 30 дней", "data": status})
		return
	}
	response, err := callVPNBridge(c.Request.Context(), "activate", userID)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !response.OK {
		common.ApiError(c, errors.New(response.Message))
		return
	}
	status.Active = true
	if response.Client != nil {
		status.ExpiresAt = response.Client.ExpiresAt
		status.Subscription = response.Client.Subscription
		status.Vless = response.Client.Vless
	}
	common.ApiSuccess(c, gin.H{"status": status})
}

func DeactivateVPN(c *gin.Context) {
	response, err := callVPNBridge(c.Request.Context(), "deactivate", c.GetInt("id"))
	if err != nil {
		common.ApiError(c, err)
		return
	}
	if !response.OK {
		common.ApiError(c, errors.New(response.Message))
		return
	}
	common.ApiSuccess(c, gin.H{"active": false})
}

type vpnStatus struct {
	Eligible     bool    `json:"eligible"`
	Active       bool    `json:"active"`
	Configured   bool    `json:"configured"`
	SpendUSD     float64 `json:"spend_usd"`
	ThresholdUSD float64 `json:"threshold_usd"`
	WindowDays   int     `json:"window_days"`
	ExpiresAt    int64   `json:"expires_at,omitempty"`
	Subscription string  `json:"subscription,omitempty"`
	Vless        string  `json:"vless,omitempty"`
}

func buildVPNStatus(ctx context.Context, userID int) (vpnStatus, error) {
	quota, err := vpnSpendQuota(ctx, userID)
	if err != nil {
		return vpnStatus{}, err
	}
	spend := float64(quota) / common.QuotaPerUnit
	status := vpnStatus{
		Eligible:     spend > vpnThresholdUSD,
		Configured:   os.Getenv("VL_VPN_BRIDGE_SOCKET") != "",
		SpendUSD:     math.Max(spend, 0),
		ThresholdUSD: vpnThresholdUSD,
		WindowDays:   30,
	}
	if status.Configured {
		bridge, bridgeErr := callVPNBridge(ctx, "status", userID)
		if bridgeErr == nil && bridge.OK && bridge.Client != nil {
			if status.Eligible {
				status.Active = true
				status.ExpiresAt = bridge.Client.ExpiresAt
			} else {
				// Revoke on the next authenticated status check when the rolling
				// 30-day spend condition is no longer met.
				_, _ = callVPNBridge(ctx, "deactivate", userID)
			}
		}
	}
	return status, nil
}

func vpnSpendQuota(ctx context.Context, userID int) (int64, error) {
	if userID <= 0 || model.LOG_DB == nil {
		return 0, errors.New("VPN: не удалось определить пользователя или журнал расходов")
	}
	var row vpnSpendRow
	start := time.Now().Add(-vpnSpendWindow).Unix()
	err := model.LOG_DB.WithContext(ctx).Model(&model.Log{}).
		Select("COALESCE(SUM(CASE WHEN type = ? THEN quota WHEN type = ? THEN -quota ELSE 0 END), 0) AS quota", model.LogTypeConsume, model.LogTypeRefund).
		Where("user_id = ? AND type IN (?, ?) AND created_at > ?", userID, model.LogTypeConsume, model.LogTypeRefund, start).
		Scan(&row).Error
	return row.Quota, err
}

func callVPNBridge(ctx context.Context, operation string, userID int) (vpnBridgeResponse, error) {
	socket := os.Getenv("VL_VPN_BRIDGE_SOCKET")
	if socket == "" {
		return vpnBridgeResponse{}, errors.New("VPN пока не настроен на сервере")
	}
	payload, err := json.Marshal(map[string]any{"operation": operation, "user_id": userID})
	if err != nil {
		return vpnBridgeResponse{}, err
	}
	transport := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 3 * time.Second}).DialContext(ctx, "unix", socket)
	}}
	client := &http.Client{Transport: transport, Timeout: 6 * time.Second}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://bridge/v1/vpn", bytesReader(payload))
	if err != nil {
		return vpnBridgeResponse{}, err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		return vpnBridgeResponse{}, fmt.Errorf("VPN bridge unavailable: %w", err)
	}
	defer response.Body.Close()
	var result vpnBridgeResponse
	if err := json.NewDecoder(response.Body).Decode(&result); err != nil {
		return vpnBridgeResponse{}, fmt.Errorf("VPN bridge returned invalid response: %w", err)
	}
	if response.StatusCode >= 400 {
		return result, fmt.Errorf("VPN bridge request failed with status %d", response.StatusCode)
	}
	return result, nil
}

func bytesReader(payload []byte) *bytes.Reader { return bytes.NewReader(payload) }
