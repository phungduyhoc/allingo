-- Đếm số dòng mọi bảng nghiệp vụ (schema iam, catalog, learn, ai, billing, ops, cms, drizzle) – dùng để so khớp sau khôi phục.
-- Bảng cha phân vùng cũng được đếm (tổng các phân vùng) – hai phía so cùng cách nên không ảnh hưởng.
SELECT format('%s.%s', table_schema, table_name) AS tbl,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint AS n
FROM information_schema.tables
WHERE table_type = 'BASE TABLE'
  AND table_schema IN ('iam', 'catalog', 'learn', 'ai', 'billing', 'ops', 'cms', 'drizzle')
ORDER BY 1;
