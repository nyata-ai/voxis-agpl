package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestDeleteTranscriptionRequiresSummaryWriteForScopedCredentials(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	chain := []gin.HandlerFunc{func(c *gin.Context) {
		c.Set("auth_method", "api_key")
		c.Set("scopes", strings.Split(c.GetHeader("X-Test-Scopes"), ","))
	}}
	chain = append(chain, requireScopes(deleteTranscriptionScopes)...)
	chain = append(chain, func(c *gin.Context) { c.Status(http.StatusNoContent) })
	router.DELETE("/transcriptions/:id", chain...)

	cases := []struct {
		scopes string
		want   int
	}{
		{"transcription:write", http.StatusForbidden},
		{"summary:write", http.StatusForbidden},
		{"transcription:write,summary:write", http.StatusNoContent},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodDelete, "/transcriptions/t-1", http.NoBody)
		req.Header.Set("X-Test-Scopes", tc.scopes)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Fatalf("scopes %q: status %d, want %d", tc.scopes, rec.Code, tc.want)
		}
	}
}

// The admin group sits outside the capped API group; its chain must refuse an
// oversized body before auth or the handler runs.
func TestAdminAuthChainCapsJSONBodies(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	admin := router.Group("/api/v1/admin")
	admin.Use(adminAuthChain(nil, "voxis-api", []string{"voxis-app"})...)
	admin.PUT("/llm/prompts/:key", func(c *gin.Context) {
		t.Error("handler must not run for an oversized body")
		c.Status(http.StatusOK)
	})

	big := int(adminJSONMaxBodyBytes) + 1
	req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/llm/prompts/x", strings.NewReader(strings.Repeat("a", big)))
	req.ContentLength = int64(big)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusRequestEntityTooLarge)
	}
}
