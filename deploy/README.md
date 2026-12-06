# Demo deployment
 
Decision: [ADR-0014](../docs/adr/0014-demo-hosting-provider.md) — one VPS, Docker Compose, Caddy for HTTPS, images from GHCR.
Release flow: PR `develop → main`, tag `vX.Y.Z` on `main` → `.github/workflows/deploy.yml`.
 
## One-time setup of the server
 
1. Create a small Ubuntu VPS (check current student offers and prices) and a DNS `A` record for the demo domain.
2. Install Docker Engine with the Compose plugin (official Docker instructions for Ubuntu).
3. Create a user for deployments and add it to the `docker` group. Allow SSH keys only (no password login).
4. Firewall: allow `22`, `80`, `443` (and `443/udp` for HTTP/3), deny the rest.
5. Make a deploy key on your computer: `ssh-keygen -t ed25519 -f triobank_deploy -C triobank-deploy`.
   Put `triobank_deploy.pub` into `~/.ssh/authorized_keys` of the deploy user.
6. Get the server host key for pinning: `ssh-keyscan -t ed25519 <server-ip>`.
 
## GitHub Environment `demo` (Settings → Environments)
 
| Name | Kind | Value |
|---|---|---|
| `DEMO_DOMAIN` | variable | e.g. `demo.example.com` |
| `DEMO_SSH_HOST` | secret | server IP or host name |
| `DEMO_SSH_USER` | secret | the deploy user |
| `DEMO_SSH_KEY` | secret | private key `triobank_deploy` (whole file) |
| `DEMO_SSH_KNOWN_HOSTS` | secret | output of `ssh-keyscan` from step 6 |
| `DEMO_DB_PASSWORD` | secret | `openssl rand -base64 24` |
| `DEMO_JWT_SECRET` | secret | `openssl rand -base64 32` (at least 32 characters) |
| `DEMO_ADMIN_EMAIL` | secret | admin login of the demo |
| `DEMO_ADMIN_PASSWORD` | secret | strong password (BR-02) |
 
Secrets must not contain `'`: they are written to the `.env` file on the server inside single quotes.
 
## Deploy, check, roll back
 
- Deploy: push the tag. The workflow checks the tag is on `main`, builds both images, copies the compose file and
  `.env` to the server, restarts the stack and waits until `https://<domain>/actuator/health` reports `UP`.
- Check by hand: `ssh <server> 'cd ~/triobank && docker compose ps && docker compose logs --tail=100 backend'`.
- Roll back: Actions → Deploy (demo) → Run workflow → enter an older tag (the images are rebuilt from that tag).
- Reset the demo data: `docker compose down -v` on the server, then run the workflow again (seed comes from `db/demo`).
- The database volume is not backed up; the demo data can be recreated from the seed.
 
## Names of the backend variables
 
`docker-compose.demo.yml` passes `DB_URL`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`,
`CORS_ALLOWED_ORIGINS` ([10 §7](../docs/10-devops.md)). They must match the placeholders in `application.yml`.
 