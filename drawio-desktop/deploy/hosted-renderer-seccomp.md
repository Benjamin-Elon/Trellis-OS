# Local renderer sandbox

`hosted-renderer-seccomp.json` derives from the [Moby default profile at 8c7b0d2](https://github.com/moby/profiles/blob/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json), distributed under the [Apache License 2.0](moby-profiles-LICENSE). The original file has SHA-256 `3320527d4568265ac97a077609b1bfd4cfd0d789eeb9239b7e094b1526675406`.

Trellis appended two rules for the x86-64 Docker Desktop campaign. Chromium's sandbox creates user, PID and network namespaces. The additional clone rule keeps the original namespace mask except for those flags. The unshare rule permits only combinations of those three flags. The profile is used by the non-root hosting and test runner containers with no new privileges. The local broker, proxy, peer and operator use Docker's default profile.

The runtime image retains Chromium's sandbox. Keep the namespace checks, non-root account and field renderer tests together when upgrading the base profile.
