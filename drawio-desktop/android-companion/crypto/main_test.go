package main // NEW
import (
	"bytes"
	"crypto/ed25519"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"strings"
	"testing"
)

// Cross-platform records must verify with the same key encoding used by desktop's Node crypto. // NEW
func TestSigning(t *testing.T) {
	var out bytes.Buffer
	if err := run(strings.NewReader(`{"operation":"generate"}`), &out); err != nil {
		t.Fatal(err)
	}
	var keys response
	if err := json.Unmarshal(out.Bytes(), &keys); err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(request{Operation: "sign", PrivateKey: keys.PrivateKey, Text: `{"kind":"test","value":1}`})
	out.Reset()
	if err := run(bytes.NewReader(encoded), &out); err != nil {
		t.Fatal(err)
	}
	var signed response
	json.Unmarshal(out.Bytes(), &signed)
	block, _ := pem.Decode([]byte(keys.PublicKey))
	parsed, _ := x509.ParsePKIXPublicKey(block.Bytes)
	signature, _ := base64.StdEncoding.DecodeString(signed.Signature)
	if !ed25519.Verify(parsed.(ed25519.PublicKey), []byte(`{"kind":"test","value":1}`), signature) {
		t.Fatal("signature failed")
	}
	if ed25519.Verify(parsed.(ed25519.PublicKey), []byte(`{"kind":"test","value":2}`), signature) {
		t.Fatal("changed body verified")
	}
}
func TestRejectInvalidRequests(t *testing.T) {
	for _, input := range []string{`{"operation":"shell"}`, `{"operation":"generate","path":"secret"}`, `{"operation":"generate"}{}`, `{"operation":"sign","privateKey":"invalid"}`} {
		var out bytes.Buffer
		if run(strings.NewReader(input), &out) == nil {
			t.Fatal("accepted invalid input")
		}
	}
} // NEW
