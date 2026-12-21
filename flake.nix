{
  description = "Tucano — a team of AI agents on your computer (Linux x86_64)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      inherit (pkgs) lib;

      # Electron is not built from source: the binary release is what the app's
      # package-lock asks for (44.x), and nixpkgs' wrapped build already carries the
      # Chromium, GTK and GStreamer libraries (through RPATH and the wrapper's env).
      electron = pkgs.electron_44-bin;
      nodejs = pkgs.nodejs_24;

      tucano = pkgs.buildNpmPackage (finalAttrs: {
        pname = "tucano";
        version = (lib.importJSON ./package.json).version;
        src = ./.;

        nodejs = nodejs;
        npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
        npmConfigHook = pkgs.importNpmLock.npmConfigHook;

        # Everything the build needs comes from npmDeps; Electron's own binary is
        # supplied by nixpkgs, so npm must not download or rebuild anything.
        npmFlags = [ "--ignore-scripts" ];
        npmRebuildFlags = [ "--ignore-scripts" ];
        env = {
          ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
          TUCANO_TELEMETRY_SECRET = "";
        };

        nativeBuildInputs = [ pkgs.makeWrapper ];

        # The app is not packaged by electron-builder here: it runs from the built
        # output directory with electron-vite's output, so app.isPackaged stays false.
        # That is also what `npm run dev` does, and it keeps updates and the tray's
        # installed-app behaviour off.
        installPhase = ''
          runHook preInstall

          mkdir -p $out/lib/tucano $out/bin
          cp package.json $out/lib/tucano/
          cp -r out build $out/lib/tucano/
          # package.json's file: dependencies (keytar and the absent Azure packages)
          # are relative symlinks from node_modules to this folder.
          cp -r vendor $out/lib/tucano/

          # Only the runtime dependencies belong in the closure. This runs offline:
          # the dependencies already are in node_modules and npm only removes the
          # development ones.
          npm prune --omit=dev --ignore-scripts --offline --no-audit --no-fund
          cp -r node_modules $out/lib/tucano/node_modules

          # Desktop entry and hicolor icons, so installing the package (for
          # example with home-manager or nix profile) adds it to launchers.
          install -Dm644 build/tucano.desktop $out/share/applications/tucano.desktop
          for icon in build/icons/*.png; do
            size=$(basename "$icon" .png)
            install -Dm644 "$icon" "$out/share/icons/hicolor/$size/apps/tucano.png"
          done

          makeWrapper "${electron}/bin/electron" "$out/bin/tucano" \
            --add-flags "$out/lib/tucano" \
            --set-default ELECTRON_OVERRIDE_DIST_PATH "${electron}/libexec/electron" \
            --set-default ELECTRON_SKIP_BINARY_DOWNLOAD "1"

          runHook postInstall
        '';

        meta = {
          description = "Tucano — a team of AI agents on your computer";
          homepage = "https://tucano.sh";
          license = lib.licenses.asl20;
          platforms = [ "x86_64-linux" ];
          mainProgram = "tucano";
        };
      });
    in
    {
      packages.${system} = {
        inherit tucano;
        default = tucano;
      };

      apps.${system}.default = {
        type = "app";
        program = lib.getExe tucano;
        meta.description = "Tucano — a team of AI agents on your computer";
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [
          nodejs

          # The app's Electron. electron-vite reads ELECTRON_EXEC_PATH; the
          # node_modules/electron shim (used by Playwright and `npx electron`)
          # reads ELECTRON_OVERRIDE_DIST_PATH. Both point at nixpkgs' Electron.
          electron

          # Building native/whatsapp (WhatsApp link helper) and running the repo's
          # test suites (which use Go for that helper and Python for a local HTTP
          # server).
          pkgs.go
          pkgs.python3
          pkgs.glib.bin

          # Prebuilt Electron tooling downloads the harnesses, whisper and the
          # WhatsApp helper from their own releases; curl and git are what they use.
          pkgs.curl
          pkgs.git
          pkgs.xvfb-run
        ];

        env = {
          ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
          ELECTRON_EXEC_PATH = "${electron}/bin/electron";
          ELECTRON_OVERRIDE_DIST_PATH = "${electron}/libexec/electron";
          # Used by the repo's Playwright scripts when they launch the app.
          TUCANO_ELECTRON = "${electron}/bin/electron";
        };

        shellHook = ''
          if [ ! -d node_modules ]; then
            echo
            echo "tucano: node_modules is missing. Run: npm ci"
            echo
          fi
        '';
      };

      formatter.${system} = pkgs.nixfmt;
    };
}
