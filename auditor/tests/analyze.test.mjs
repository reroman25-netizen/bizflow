import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyze } from '../analyze.mjs';

test('reports missing fields and conflict targets, validates joins, isolates unknowns', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tiyin-analyzer-'));
  try {
    fs.mkdirSync(path.join(root, 'app'));
    fs.writeFileSync(path.join(root, 'app/example.ts'), `
      declare const supabase: any;
      declare const dynamic: string;
      supabase.from('orders').select('alias:id, buyer:customers!customer_id(id), missing').eq('customer_id', 1);
      supabase.from('orders').upsert({ id: 2, customer_id: 1 }, { onConflict: 'id' });
      supabase.from('orders').upsert({ id: 2, extra: 1 }, { onConflict: 'customer_id' });
      supabase.from('orders').select(dynamic);
      supabase.storage.from('business-media').getPublicUrl('path');
      supabase.from('missing_table').select('*');
      supabase.channel('orders').on('postgres_changes', { schema: 'public', table: 'orders' }, () => {});
      Array.from('ignored');
    `);
    const result = analyze({
      format_version: 1, schema: 'public', relations: [
        { name: 'customers', columns: [{ name: 'id' }], constraints: [], indexes: [] },
        {
          name: 'orders', columns: [{ name: 'id' }, { name: 'customer_id' }],
          constraints: [{ type: 'f', name: 'fk', columns: ['customer_id'], references_schema: 'public', references_table: 'customers' }],
          indexes: [{ unique: true, valid: true, immediate: true, partial: false, key_columns: ['id'] }],
          publications: ['supabase_realtime'],
        },
      ],
    }, root);
    assert.equal(result.database_queries, 5);
    assert.deepEqual(result.findings.map(({ status, kind, object }) => [status, kind, object]), [
      ['mismatch', 'missing_column', 'orders.missing'],
      ['mismatch', 'missing_column', 'orders.extra'],
      ['mismatch', 'missing_conflict_index', 'orders'],
      ['unresolved', 'projection', 'orders'],
      ['unresolved', 'storage', 'business-media'],
      ['mismatch', 'missing_relation', 'missing_table'],
    ]);
    assert.ok(result.findings.every(item => item.file === 'app/example.ts' && item.line > 0));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
