// Native community signing uses Go's standard Ed25519 implementation on every supported Android version. // NEW
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"os"
)

type request struct {
	Operation  string `json:"operation"`
	PrivateKey string `json:"privateKey"`
	Text       string `json:"text"`
}
type response struct {
	PublicKey  string `json:"publicKey,omitempty"`
	PrivateKey string `json:"privateKey,omitempty"`
	Signature  string `json:"signature,omitempty"`
}

// run has no filesystem or network access; private keys travel only over the native parent's pipes. // NEW
func run(input io.Reader, output io.Writer) error {
	var r request
	decoder := json.NewDecoder(io.LimitReader(input, 1024*1024+1))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&r); err != nil {
		return fmt.Errorf("invalid signing request")
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return fmt.Errorf("one signing request is required")
	}
	var result response
	switch r.Operation {
	case "generate":
		pub, key, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return err
		}
		defer clear(key)
		pubBytes, err := x509.MarshalPKIXPublicKey(pub)
		if err != nil {
			return err
		}
		keyBytes, err := x509.MarshalPKCS8PrivateKey(key)
		if err != nil {
			return err
		}
		defer clear(keyBytes)
		result.PublicKey = string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: pubBytes}))
		result.PrivateKey = string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyBytes}))
	case "sign":
		if len(r.Text) > 256*1024 {
			return fmt.Errorf("signing input exceeds its limit")
		}
		block, trailing := pem.Decode([]byte(r.PrivateKey))
		if block == nil || len(trailing) != 0 || block.Type != "PRIVATE KEY" {
			return fmt.Errorf("invalid signing key")
		}
		defer clear(block.Bytes)
		parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return fmt.Errorf("invalid signing key")
		}
		key, ok := parsed.(ed25519.PrivateKey)
		if !ok {
			return fmt.Errorf("Ed25519 signing key required")
		}
		defer clear(key)
		result.Signature = base64.StdEncoding.EncodeToString(ed25519.Sign(key, []byte(r.Text)))
	default:
		return fmt.Errorf("unsupported signing operation")
	}
	return json.NewEncoder(output).Encode(result)
}

func main() {
	if err := run(os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		os.Exit(1)
	}
} // NEW
