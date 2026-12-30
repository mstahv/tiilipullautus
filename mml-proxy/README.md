# mml-proxy

A caching proxy for the open vector tile service of the National Land Survey of Finland
(Maanmittauslaitos, MML; `avoin-karttakuva.maanmittauslaitos.fi/vectortiles/`). The API key stays on the
server, so a public map page works without showing a key to its visitors. Quarkus, Java 25.

For your own use on your own machine you do not need this: put your key in `viewer/config.local.js`.

- Requests are passed to MML with the same paths, and the key is added on the server.
- Addresses in styles and TileJSONs are rewritten to point to the proxy, and the key is removed.
- Tiles are stored on disk gzipped (about 40 % smaller) and served gzipped.
- The size is limited (5 GB by default), the least recently used entries go first. Tiles expire in 30 days, styles
  and TileJSONs in a day. If MML does not answer, the expired copy is served.
- Access can be restricted by the Origin/Referer header and/or by IP address (everything is allowed by default).
- Every two minutes, if there was traffic, the log gets a summary by origin: requests, amount of data, cache hits
  and denied requests, both of the interval and of all time.
- `/` shows help, cache statistics and the traffic by origin (shortened there: `https://map.example.org` → `m.e.o`).

## Running

Get a free API key from MML ([instructions](https://www.maanmittauslaitos.fi/en/rajapinnat/api-avaimen-ohje)).

```sh
cd mml-proxy
MML_API_KEY=... ./mvnw quarkus:dev                                  # development, http://localhost:8080/
./mvnw package                                                      # tests and target/quarkus-app/
MML_API_KEY=... java -jar target/quarkus-app/quarkus-run.jar
```

Give its address to the map in `viewer/config.local.js` (`mmlProxy`) or, for a published site, in `config.env`
(`MML_PROXY_URL`).

On a server run it as a service behind a web server that takes care of HTTPS. Set `MML_PUBLIC_URL`, otherwise the
addresses in the styles begin with `http://` and browsers refuse them. For example with systemd and Caddy:

```ini
# /etc/systemd/system/mml-proxy.service
[Service]
User=mml
EnvironmentFile=/home/mml/.env
ExecStart=/usr/bin/java -jar /home/mml/quarkus-app/quarkus-run.jar
Restart=always
[Install]
WantedBy=multi-user.target
```

```sh
# /home/mml/.env (chmod 600)
MML_API_KEY=...
MML_PUBLIC_URL=https://mml.example.org
MML_ALLOWED_ORIGINS=http://localhost:*,https://map.example.org
```

```
# Caddyfile
mml.example.org {
	reverse_proxy localhost:8080
}
```

## Settings

`src/main/resources/application.properties`, or as environment variables:

| Variable | Default | |
|---|---|---|
| `MML_API_KEY` | – | API key of MML (required) |
| `MML_PUBLIC_URL` | from the request | base address written to styles and TileJSONs |
| `MML_ALLOWED_ORIGINS` | all | e.g. `http://localhost:*,https://map.example.org` |
| `MML_ALLOWED_IPS` | – | addresses/networks that always have access, e.g. `192.0.2.10,2001:db8::/48` |
| `MML_ALLOW_WITHOUT_ORIGIN` | `false` | with a restriction: are requests without Origin/Referer allowed |
| `MML_CACHE_DIR` | `~/mml-cache` | not in the directory of the application |
| `MML_CACHE_MAX_SIZE` | `5G` | |
| `MML_STATS_INTERVAL` | `2m` | how often traffic is logged |
| `MML_STATS_FILE` | `~/mml-stats.tsv` | all-time statistics, no IP addresses |

With an IP restriction, a proxy in front hides the addresses of the clients: also set
`QUARKUS_HTTP_PROXY_PROXY_ADDRESS_FORWARDING=true`, and make sure that the port is not reachable from outside.

An origin restriction stops the maps of other sites, but not direct downloads, since headers can be forged. By the
terms of use of MML the service is not meant for large volumes; the cache reduces the requests sent to it.
Attribution: Maanmittauslaitos (CC BY 4.0).
