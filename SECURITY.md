# Security

Only the latest beta is maintained. Use a trusted gateway with HTTPS and authentication. Restrict outbound access and configure SFTP_HOSTS. Browser storage retains host fingerprints, connection metadata and bookmarks. Avoid shared browser profiles.

Report suspected security issues privately via [GitHub private vulnerability reporting](https://github.com/ImSmallSao/litessh/security/advisories/new). Include the version and impact. Do not include passwords, private keys or session tokens.

The terminal grants interactive access with the remote account’s permissions. Protect WebSocket upgrades with the same access policy as HTTP. Limit SSH targets with SFTP_HOSTS, which applies to both channels. Never send credentials or terminal transcripts in a report.
