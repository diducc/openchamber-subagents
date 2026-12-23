# Marketplace release procedure

The Orbit artwork lives in `marketplace/orbit.webp`. Packaging uses it for the Marketplace icon and the VS Code startup splash. The activity bar uses a monochrome orbital mark to follow the VS Code theme.

The upstream workspace manifest and lockfile are intentionally unchanged. The branding overlay creates a temporary prebuilt extension with ID `diducc.agent-center`; it does not rename runtime command/configuration IDs. The original OpenChamber extension should not be enabled at the same time.

With Bun 1.4.5 and Node 24.24.0:

```sh
bun install --frozen-lockfile
NODE_OPTIONS=--max-old-space-size=6144 VITE_DIDUCC_AGENT_CENTER=true bun run vscode:build
node marketplace/package.mjs 0.1.0
python3 marketplace/verify.py 0.1.0
```

Install the generated file from `marketplace-output/` using VS Code's **Install from VSIX** command. Test activation, OpenCode connection, Agent Control Center, a parent/child agent session, and reload on the intended platforms before release.

GitHub Actions runs build/verify for pull requests and stores the VSIX as an artifact. Manual dispatch defaults to build only. Publication requires the main branch, an explicit `publish: true`, and the repository's existing Marketplace trusted publisher policy. Do not enable publication without maintainer approval. Version numbers are intentionally independent of upstream.

Review dependency changes and the generated license inventory on every upstream sync. The notice collection includes installed build-only dependencies as well as shipped code and vendored Ghostty/T3 Code/font notices. Packages without a top-level license file are listed separately and need review against the actual shipped bundle. Additional license texts were obtained from the upstream OpenCode and Remix Icon repositories. This inventory is not a legal certification. The custom logo does not use Remix Icon artwork.
