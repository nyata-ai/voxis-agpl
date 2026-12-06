// Package api embeds the Voxis OpenAPI contract.
package api

import _ "embed"

// OpenAPISpec is the public-safe OSS specification.
//
//go:embed openapi.yaml
var OpenAPISpec []byte
