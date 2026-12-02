# Trellis OS AppImage integration v1 # NEW: attach only to the installed, root-owned image, never a writable mount wildcard.
abi <abi/4.0>, # NEW
include <tunables/global> # NEW

profile "trellis-os-appimage" "/opt/trellis-os-appimage/Trellis-OS.AppImage" flags=(unconfined) { # NEW: preserve normal app permissions while opting this executable into user namespaces.
  userns, # NEW: Chromium still applies its own namespace and seccomp sandbox.
  include if exists <local/trellis-os-appimage> # NEW: administrator overrides remain separate from this owned integration file.
} # NEW
