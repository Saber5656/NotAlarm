# Expo SDK compatibility

This project targets Expo SDK 57 to match the user's installed iPhone Expo Go (SDK 57).

On 2026-09-05 the user explicitly approved replacing the former SDK 54 pin after a physical-device compatibility error. Expo Go remains the default for development. That SDK decision alone grants no authority to sign, use credentials, submit to the store, or migrate development builds.

On 2026-12-24 the owner chose TestFlight for personal iPhone testing. Follow [the iOS test distribution steps](docs/RELEASE_PROFILES.md) and use TestFlight Internal Only for this purpose. Keep access limited to the owner. Confirm the app record before an initial upload. App Review submission requires separate confirmation. External testing and public release are outside this scope.

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing SDK-dependent code. Keep dependencies aligned with the SDK using Expo's version checks. Future SDK-major or distribution changes require explicit approval and a documented decision. A successful manifest/bundle request is not proof of a successful physical-device launch.
