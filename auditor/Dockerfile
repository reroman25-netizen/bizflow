FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=secret,id=build_ca \
    if [ -r /run/secrets/build_ca ]; then export SSL_CERT_FILE=/run/secrets/build_ca; fi; \
    go mod download
COPY main.go ./
COPY sql/permission-check.sql sql/snapshot.sql ./sql/
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/tiyin-auditor .

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/tiyin-auditor /tiyin-auditor
USER 65532:65532
ENV GOMAXPROCS=1 GOMEMLIMIT=48MiB
EXPOSE 8090
ENTRYPOINT ["/tiyin-auditor"]
