# Hanasand App repository instructions

Follow the parent `../AGENTS.md` and the adopted Compress workflows for general agent behavior, code quality, coordination, and review.

## Mobile builds and TestFlight

- Network failures such as `ENOTFOUND`, DNS lookup failures, connection timeouts, or unreachable Expo/Git hosts can be caused by the command sandbox blocking outbound network access. Treat these as a likely sandbox restriction, not proof that the service is down. Retry the same command with `sandbox_permissions: "require_escalated"` and a clear `justification` so network access can be reviewed and enabled. Do not change endpoints, credentials, or the request just to work around a sandbox network error. If escalation is rejected, report that specific blocker and continue any local work that does not need network access.
- Build every platform locally. Always pass `--local` to `eas build`; do not start an EAS hosted build. Build iOS and Android in separate commands.
- With Xcode 27 and newer, use Device Hub to install, launch, and inspect the app on the connected development device; do not use the Simulator app workflow. With older Xcode versions, use the Simulator app as usual. Build locally for the selected target before installing.
- For iOS builds on Xcode 27, put `/usr/bin:/bin:/usr/sbin:/sbin` before Homebrew in `PATH` so IPA export uses Apple's `rsync`.
- Use the production profile and a new iOS build number for TestFlight. Submit the exact current local IPA; do not submit an older queued or completed artifact.
- After upload, check the build in App Store Connect under **TestFlight → iOS Builds**. Complete any Export Compliance form for that build, then confirm processing and compliance are complete and that the build is available to the intended testers.
- `app.json` declares `ITSAppUsesNonExemptEncryption: false`. Answer Apple's encryption questions truthfully for the shipped app; the plist declaration alone does not prove that App Store Connect has cleared the build.
- See `README.md` under **Mobile releases** for local iOS and Android commands, submission, and compliance steps.
