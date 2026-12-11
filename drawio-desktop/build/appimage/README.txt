TrellisOS AppImage on Ubuntu 24.04 and 26.04 # CHANGE: TrellisOS branding.

Extract trellis-os-appimage-integration.tar.gz into a directory. Keep install.sh
and trellis-os-appimage.profile together, then install the trusted AppImage:

  sudo bash install.sh "/path/to/TrellisOS-x86_64-VERSION.AppImage" # CHANGE: TrellisOS branding.
  trellis-os-appimage

The installer copies the original AppImage into /opt/trellis-os-appimage and loads
an AppArmor profile attached only to that root-owned executable. It grants the
user namespaces needed by Chromium's sandbox. Global AppArmor settings remain
unchanged; the executable is not setuid and Chromium sandboxing stays enabled.
The AppArmor profile uses the same unconfined-plus-userns model as the deb package;
it is not a new filesystem-confinement policy for the entire application.

Install FUSE 2 support if your desktop lacks it: sudo apt install libfuse2t64
A working desktop tray host and unlocked credential keyring are also required
for the identity/background-sharing flows. The application itself runs as your
normal user. The installer requires Ubuntu's enabled AppArmor and parser.
It refuses symlinked or writable installation paths and does not repair machine
directory permissions automatically.

To update, quit Trellis and run the same installer with the new AppImage. Download
filenames and locations can change because the installed executable path stays
fixed. Moving the installed image elsewhere removes this profile's coverage.
Launching an arbitrary downloaded copy directly does not use this integration.
There is no automatic installation or privileged update from inside the AppImage.

To remove the application and this integration:

  sudo bash install.sh --remove

User documents, identity data, and administrator overrides under
/etc/apparmor.d/local/trellis-os-appimage are retained. This installer uses a
separate path, launcher, and profile from the deb package.
