datastore:
  engine: postgres
  uri: postgres://openfga:{{secret:openfga_db_password}}@postgres:5432/openfga?sslmode=disable
authn:
  method: preshared
  preshared:
    keys: ["{{secret:openfga_preshared_key}}"]
playground:
  enabled: false
