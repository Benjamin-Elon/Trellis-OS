#!/usr/bin/env bash
# Install the AppImage and its executable-scoped Ubuntu 24.04+ AppArmor integration. # NEW
set -euo pipefail # NEW
install_directory=/opt/trellis-os-appimage # NEW
installed_image="$install_directory/Trellis-OS.AppImage" # NEW
installed_profile=/etc/apparmor.d/trellis-os-appimage # NEW
launcher=/usr/local/bin/trellis-os-appimage # NEW
script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)" # NEW
staged_image= staged_profile= # NEW
cleanup() { # NEW: remove only temporary files allocated by this invocation.
  if [[ -n "$staged_image" ]]; then rm -f -- "$staged_image"; fi # NEW
  if [[ -n "$staged_profile" ]]; then rm -f -- "$staged_profile"; fi # NEW
} # NEW
trap cleanup EXIT # NEW
fail() { printf '%s\n' "$*" >&2; exit 1; } # NEW
[[ "$EUID" -eq 0 ]] || fail 'Run this installer with sudo; the AppArmor profile and installed executable must be root-owned.' # NEW
[[ "$#" -eq 1 ]] || fail 'Usage: sudo bash install.sh /path/to/Trellis.AppImage | --remove' # NEW
command -v apparmor_parser >/dev/null || fail 'Install Ubuntu AppArmor before configuring the AppImage.' # NEW

# Refuse symlinks and writable destinations before changing privileged integration files. # NEW
for directory in /opt /etc/apparmor.d /usr/local /usr/local/bin; do # NEW
  [[ -d "$directory" && ! -L "$directory" ]] || fail "Unsafe integration directory: $directory" # NEW
  [[ "$(stat -c %u "$directory")" == 0 ]] || fail "Integration directory is not root-owned: $directory" # NEW
  [[ -z "$(find "$directory" -maxdepth 0 -perm /022 -print)" ]] || fail "Integration directory is writable by other users: $directory" # NEW
done # NEW
if [[ -e "$install_directory" || -L "$install_directory" ]]; then # NEW
  [[ -d "$install_directory" && ! -L "$install_directory" && "$(stat -c %u "$install_directory")" == 0 ]] || fail 'Unsafe existing AppImage installation directory.' # NEW
  [[ -z "$(find "$install_directory" -maxdepth 0 -perm /022 -print)" ]] || fail 'The existing AppImage directory is writable by other users.' # NEW
fi # NEW
for target in "$installed_image" "$installed_profile"; do # NEW
  [[ ! -L "$target" ]] || fail "Refusing a symlink at $target" # NEW
  if [[ -e "$target" ]]; then [[ -f "$target" && "$(stat -c %u "$target")" == 0 ]] || fail "Unsafe existing integration file: $target"; fi # NEW
  if [[ -e "$target" ]]; then [[ -z "$(find "$target" -maxdepth 0 -perm /022 -print)" ]] || fail "Existing integration file is writable by other users: $target"; fi # NEW
done # NEW
if [[ -e "$installed_profile" ]]; then # NEW
  head -n 1 "$installed_profile" | grep -Eq '^# Trellis( OS|OS) AppImage integration v1( #|$)' || fail 'The existing AppArmor file is not owned by this integration.' # CHANGE: accept legacy and TrellisOS ownership headers.
fi # NEW
if [[ -e "$launcher" || -L "$launcher" ]]; then # NEW
  [[ -L "$launcher" && "$(readlink -- "$launcher")" == "$installed_image" ]] || fail 'The launcher path belongs to another installation.' # NEW
fi # NEW

if [[ "$1" == --remove ]]; then # NEW
  if [[ -f "$installed_profile" ]]; then # NEW
    if [[ -r /sys/kernel/security/apparmor/profiles ]] && grep -q '^trellis-os-appimage (' /sys/kernel/security/apparmor/profiles; then apparmor_parser --remove "$installed_profile"; fi # NEW: removal is also safe after an administrator has already unloaded the policy.
    rm -- "$installed_profile" # NEW
  fi # NEW
  if [[ -L "$launcher" ]]; then rm -- "$launcher"; fi # NEW
  if [[ -f "$installed_image" ]]; then rm -- "$installed_image"; fi # NEW
  if [[ -d "$install_directory" ]]; then rmdir --ignore-fail-on-non-empty -- "$install_directory"; fi # NEW
  printf '%s\n' 'Removed AppImage integration; user documents, identities, and local AppArmor overrides were retained.' # NEW
  exit 0 # NEW
fi # NEW

source_image="$(realpath -e -- "$1")" # NEW
[[ -f "$source_image" ]] || fail 'The AppImage must be a regular file.' # NEW
[[ "$(od -An -tx1 -N4 -- "$source_image" | tr -d ' \n')" == 7f454c46 ]] || fail 'The supplied file is not an ELF AppImage.' # NEW
[[ "$(od -An -tx1 -j8 -N3 -- "$source_image" | tr -d ' \n')" == 414902 ]] || fail 'The supplied file is not a supported Type 2 AppImage.' # NEW
profile_source="$script_directory/trellis-os-appimage.profile" # NEW
[[ -f "$profile_source" ]] || fail 'Keep trellis-os-appimage.profile alongside install.sh.' # NEW
[[ -r /sys/module/apparmor/parameters/enabled ]] && grep -q '^Y' /sys/module/apparmor/parameters/enabled || fail 'AppArmor must be enabled for this Ubuntu integration.' # NEW
apparmor_parser --skip-kernel-load "$profile_source" # NEW: reject unsupported policy syntax before installing anything.
install -d -o root -g root -m 0755 -- "$install_directory" # NEW
staged_image="$(mktemp "$install_directory/.Trellis-OS.AppImage.XXXXXX")" # NEW
staged_profile="$(mktemp /etc/apparmor.d/.trellis-os-appimage.XXXXXX)" # NEW
install -o root -g root -m 0755 -- "$source_image" "$staged_image" # NEW
install -o root -g root -m 0644 -- "$profile_source" "$staged_profile" # NEW
apparmor_parser --replace --skip-read-cache "$staged_profile" # NEW: grant userns to this executable without creating cache entries under temporary filenames.
mv -f -- "$staged_profile" "$installed_profile"; staged_profile= # NEW
mv -f -- "$staged_image" "$installed_image"; staged_image= # NEW: same-filesystem rename preserves the previous image until replacement succeeds.
ln -sfn -- "$installed_image" "$launcher" # NEW
printf '%s\n' 'Installed TrellisOS AppImage. Start it as your normal user with: trellis-os-appimage' # NEW
