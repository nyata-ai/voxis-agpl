package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"

	"github.com/voxis/backend/internal/domain"
)

// The stream, stream-token and download gates share rejectUnscanned. It is an
// allow-list: only a clean or deliberately skipped scan serves bytes; an empty
// or unknown status is blocked like a failed one.
func TestRejectUnscanned(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		scanStatus string
		wantReject bool
		wantCode   int
	}{
		{domain.ScanStatusClean, false, http.StatusOK},
		{domain.ScanStatusSkipped, false, http.StatusOK},
		{domain.ScanStatusPending, true, http.StatusConflict},
		{domain.ScanStatusInfected, true, http.StatusForbidden},
		{domain.ScanStatusError, true, http.StatusForbidden},
		{"", true, http.StatusForbidden},
		{"scan_something_new", true, http.StatusForbidden},
	}
	for _, tt := range tests {
		t.Run("status="+tt.scanStatus, func(t *testing.T) {
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)

			rejected := rejectUnscanned(c, tt.scanStatus)

			assert.Equal(t, tt.wantReject, rejected)
			assert.Equal(t, tt.wantCode, w.Code)
		})
	}
}
