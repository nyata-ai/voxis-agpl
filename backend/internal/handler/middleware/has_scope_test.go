package middleware

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestHasScope(t *testing.T) {
	tests := []struct {
		name   string
		method string
		scopes []string
		want   bool
	}{
		{"JWT without scopes keeps full access", "jwt", nil, true},
		{"JWT with the scope", "jwt", []string{"summary:read"}, true},
		{"JWT with other scopes only", "jwt", []string{"transcription:read"}, false},
		{"API key without scopes holds none", "api_key", nil, false},
		{"API key with the scope", "api_key", []string{"transcription:read", "summary:read"}, true},
		{"API key without the scope", "api_key", []string{"transcription:read"}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Set("auth_method", tt.method)
			if tt.scopes != nil {
				c.Set("scopes", tt.scopes)
			}
			if got := HasScope(c, "summary:read"); got != tt.want {
				t.Fatalf("HasScope = %v, want %v", got, tt.want)
			}
		})
	}
}
