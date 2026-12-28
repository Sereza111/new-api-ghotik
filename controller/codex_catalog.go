package controller

import (
	_ "embed"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/gin-gonic/gin"
	"github.com/hashicorp/go-version"
)

// Upstream OpenAI Codex rust-v0.180.0-alpha.5, pinned in THIRD-PARTY-LICENSES.md.
// Keep native tool, context and reasoning metadata intact. Never fetch model
// instructions from a request-supplied URL or forward a VL key upstream.
//
//go:embed codex_catalog/models.json
var codexCatalogJSON []byte

type codexModelTemplate struct {
	slug    string
	minimum *version.Version
	record  map[string]any
}

var codexTemplates = sync.OnceValues(func() ([]codexModelTemplate, error) {
	var catalog struct {
		Models []map[string]any `json:"models"`
	}
	if err := common.Unmarshal(codexCatalogJSON, &catalog); err != nil {
		return nil, err
	}
	var result []codexModelTemplate
	for _, record := range catalog.Models {
		slug, _ := record["slug"].(string)
		if record["visibility"] != "list" || record["supported_in_api"] != true || !relaycommon.SupportsFast(slug) {
			continue
		}
		minimum, _ := record["minimal_client_version"].(string)
		v, err := version.NewVersion(minimum)
		if err != nil {
			return nil, err
		}
		// In particular, the bundled 6 Sol and Luna presets default to priority.
		// No VL model may select a paid speed or promote another route implicitly.
		record["default_service_tier"] = nil
		record["upgrade"] = nil
		record["availability_nux"] = nil
		result = append(result, codexModelTemplate{slug: slug, minimum: v, record: record})
	}
	return result, nil
})

func ListCodexModels(c *gin.Context) {
	c.Header("Cache-Control", "private, no-store")
	c.Writer.Header().Add("Vary", "Authorization")
	var client *version.Version
	if raw := c.Query("client_version"); raw != "" {
		var err error
		client, err = version.NewVersion(raw)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"message": "invalid client_version"}})
			return
		}
	}
	names, _, err := accessibleModelNames(c)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "get user group failed"}})
		return
	}
	templates, err := codexTemplates()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"message": "model catalog unavailable"}})
		return
	}
	now := time.Now()
	models := make([]map[string]any, 0, len(templates))
	for _, m := range templates {
		if !slices.Contains(names, m.slug) || (client != nil && client.LessThan(m.minimum)) {
			continue
		}
		record := maps.Clone(m.record)
		speeds := []string{"fast"}
		tiers := []gin.H{{"id": "priority", "name": "Fast", "description": "VL API · ×2"}}
		if multiplier := relaycommon.UltraFastRate(m.slug, now); multiplier > 0 {
			speeds = append(speeds, "ultrafast")
			tiers = append(tiers, gin.H{
				"id": "ultrafast", "name": "Ultrafast",
				"description": fmt.Sprintf("VL API · ×%d", multiplier),
			})
		}
		record["additional_speed_tiers"] = speeds
		record["service_tiers"] = tiers
		models = append(models, record)
	}
	c.JSON(http.StatusOK, gin.H{"models": models})
}
