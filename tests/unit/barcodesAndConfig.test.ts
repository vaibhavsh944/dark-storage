import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  normalizeScan,
  matchesBin,
  matchesSku,
  matchesTote,
  matchesSlot,
} from '@dark-storage/shared';
import { makeTestDb } from '../helpers/db.js';
import {
  getConfig,
  setConfig,
  getAllConfig,
  clearConfigCache,
} from '../../services/engine3-inventory/src/domain/config.js';

describe('Phase 1: Barcodes & Configuration Unit Tests', () => {
  describe('Barcode Normalization & Matchers', () => {
    it('normalizes scan input by trimming, uppercase, and stripping control chars', () => {
      expect(normalizeScan('  a-01-01  ')).toBe('A-01-01');
      expect(normalizeScan('\x02sku-001\x03')).toBe('SKU-001');
      expect(normalizeScan('\t\r\ntote-005 \n')).toBe('TOTE-005');
      expect(normalizeScan('')).toBe('');
    });

    it('matches bin scans with or without prefix and case differences', () => {
      expect(matchesBin('A-01-01', 'A-01-01')).toBe(true);
      expect(matchesBin('a-01-01', 'A-01-01')).toBe(true);
      expect(matchesBin('BIN:A-01-01', 'A-01-01')).toBe(true);
      expect(matchesBin('a-01-01', 'BIN:A-01-01')).toBe(true);
      expect(matchesBin('BIN:a-01-01', 'BIN:A-01-01')).toBe(true);

      // Negative checks
      expect(matchesBin('A-01-02', 'A-01-01')).toBe(false);
      expect(matchesBin('', 'A-01-01')).toBe(false);
      expect(matchesBin('A-01-01', '')).toBe(false);
    });

    it('matches SKU scans against sku string or product object with barcode', () => {
      // String sku
      expect(matchesSku('SKU-100', 'SKU-100')).toBe(true);
      expect(matchesSku('sku-100', 'SKU-100')).toBe(true);
      expect(matchesSku('SKU:SKU-100', 'SKU-100')).toBe(true);
      expect(matchesSku('SKU-200', 'SKU-100')).toBe(false);

      // Product object with barcode
      const product = { sku: 'SKU-100', barcode: '8901234567890' };
      expect(matchesSku('SKU-100', product)).toBe(true);
      expect(matchesSku('sku:sku-100', product)).toBe(true);
      expect(matchesSku('8901234567890', product)).toBe(true);
      expect(matchesSku('SKU:8901234567890', product)).toBe(true);

      // Negative checks
      expect(matchesSku('8900000000000', product)).toBe(false);
      expect(matchesSku('', product)).toBe(false);
    });

    it('matches tote scans with or without prefix', () => {
      expect(matchesTote('TOTE-001', 'TOTE-001')).toBe(true);
      expect(matchesTote('tote-001', 'TOTE-001')).toBe(true);
      expect(matchesTote('TOTE:TOTE-001', 'TOTE-001')).toBe(true);
      expect(matchesTote('tote-001', 'TOTE:TOTE-001')).toBe(true);

      // Negative checks
      expect(matchesTote('TOTE-002', 'TOTE-001')).toBe(false);
      expect(matchesTote('', 'TOTE-001')).toBe(false);
    });

    it('matches dispatch slot scans with or without prefix', () => {
      expect(matchesSlot('D-1', 'D-1')).toBe(true);
      expect(matchesSlot('d-1', 'D-1')).toBe(true);
      expect(matchesSlot('DISP:D-1', 'D-1')).toBe(true);
      expect(matchesSlot('d-1', 'DISP:D-1')).toBe(true);

      // Negative checks
      expect(matchesSlot('D-2', 'D-1')).toBe(false);
      expect(matchesSlot('', 'D-1')).toBe(false);
    });
  });

  describe('Configuration Domain Helpers', () => {
    let db: Database.Database;

    beforeEach(() => {
      clearConfigCache();
      db = makeTestDb();
    });

    afterEach(() => {
      clearConfigCache();
      db.close();
    });

    it('reads seeded configuration keys with correct typed values', () => {
      // INT type
      const missionLease = getConfig<number>(db, 'lease.mission_seconds');
      expect(typeof missionLease).toBe('number');
      expect(missionLease).toBe(60);

      // BOOL type
      const reqSecondCounter = getConfig<boolean>(db, 'count.require_second_counter');
      expect(typeof reqSecondCounter).toBe('boolean');
      expect(reqSecondCounter).toBe(true);

      // FLOAT type
      const weightTol = getConfig<number>(db, 'pack.weight_tolerance_pct');
      expect(typeof weightTol).toBe('number');
      expect(weightTol).toBe(8);

      // STRING type
      const pickStrat = getConfig<string>(db, 'pick.strategy');
      expect(typeof pickStrat).toBe('string');
      expect(pickStrat).toBe('SINGLE');

      // Default fallback for unknown key
      const unknownVal = getConfig<string>(db, 'non_existent_key_xyz', 'default_val');
      expect(unknownVal).toBe('default_val');

      // Throws AppError when unknown key and no defaultValue
      expect(() => {
        getConfig(db, 'non_existent_key_xyz');
      }).toThrow(/NOT_FOUND/);
    });

    it('updates configuration with setConfig and invalidates cache', () => {
      // Read initial
      expect(getConfig<number>(db, 'lease.mission_seconds')).toBe(60);

      // Update to 180
      setConfig(db, 'lease.mission_seconds', 180, 'admin_user');

      // Subsequent read gets new value immediately
      expect(getConfig<number>(db, 'lease.mission_seconds')).toBe(180);

      // Direct DB query confirms persistent update
      const row = db.prepare('SELECT value FROM system_config WHERE key = ?').get('lease.mission_seconds') as { value: string };
      expect(row.value).toBe('180');
    });

    it('throws AppError when attempting to set a non-existent configuration key', () => {
      expect(() => {
        setConfig(db, 'invalid_key_never_exists', 123, 'admin_user');
      }).toThrow(/CONFIG_KEY_NOT_FOUND|not found/i);
    });

    it('getAllConfig returns all seeded configuration key-values as a typed dictionary', () => {
      const all = getAllConfig(db);
      expect(all).toBeDefined();
      expect(typeof all).toBe('object');
      expect(all['lease.mission_seconds'].value).toBe(60);
      expect(all['count.require_second_counter'].value).toBe(true);
      expect(all['pack.weight_tolerance_pct'].value).toBe(8);
      expect(all['adjust.high_threshold_inr'].value).toBe(5000);
      expect(all['dispatch.otp_max_attempts'].value).toBe(3);
      expect(all['pick.strategy'].value).toBe('SINGLE');
      expect(all['alloc.w.velocity'].value).toBe(30);
    });

    it('clearConfigCache forces re-reading from database', () => {
      // Read initial
      expect(getConfig<number>(db, 'lease.mission_seconds')).toBe(60);

      // Manually mutate underlying db row without calling setConfig (bypassing cache invalidation)
      db.prepare("UPDATE system_config SET value = '300' WHERE key = 'lease.mission_seconds'").run();

      // Because of 5-sec TTL, cached value is still 60
      expect(getConfig<number>(db, 'lease.mission_seconds')).toBe(60);

      // Invalidate cache
      clearConfigCache();

      // Now it re-reads from DB
      expect(getConfig<number>(db, 'lease.mission_seconds')).toBe(300);
    });
  });
});
