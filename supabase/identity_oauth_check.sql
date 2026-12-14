-- Optional owner diagnostic only. No client, account, session or secret values.
BEGIN READ ONLY;
WITH required(rel, cols) AS (VALUES
 ('oauth_clients','id redirect_uris token_endpoint_auth_method client_type grant_types'),
 ('oauth_authorizations','authorization_id client_id user_id redirect_uri code_challenge code_challenge_method state expires_at nonce'),
 ('oauth_consents','user_id client_id scopes revoked_at'),
 ('sessions','id user_id oauth_client_id scopes')
)
SELECT rel, bool_and(coalesce(a.attnum > 0,false)) AS columns_present
FROM required CROSS JOIN LATERAL unnest(string_to_array(cols,' ')) AS col(name)
LEFT JOIN pg_attribute a ON a.attrelid = to_regclass('auth.'||rel)
 AND a.attname=col.name AND NOT a.attisdropped
GROUP BY rel ORDER BY rel;
ROLLBACK;
