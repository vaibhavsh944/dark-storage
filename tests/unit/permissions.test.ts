import { describe, it, expect } from 'vitest';
import { ROLES, ROLE_PERMISSIONS, can, type Role } from '@dark-storage/shared';

describe('Phase 1: Shared Permissions Unit Tests', () => {
  it('defines the exact four roles', () => {
    expect(ROLES).toEqual(['MANAGER', 'OPERATOR', 'PICKER', 'STAFF']);
  });

  it('contains expected permissions for all four roles', () => {
    for (const role of ROLES) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
      expect(Array.isArray(ROLE_PERMISSIONS[role])).toBe(true);
      expect(ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
    }
  });

  describe('Segregation of Duties & Permission Restrictions', () => {
    it('MANAGER must NEVER have physical floor execution permissions', () => {
      const forbiddenPhysicalPerms = [
        'inbound:receive',
        'putaway:execute',
        'relocate:execute',
        'count:execute',
        'pick:execute',
        'pack:execute',
        'dispatch:handover',
        'rtv:execute',
        'floortask:claim',
        'floortask:claim_pick',
      ];

      for (const perm of forbiddenPhysicalPerms) {
        expect(
          can({ role: 'MANAGER' }, perm),
          `MANAGER should NOT have physical execution perm "${perm}"`
        ).toBe(false);
      }
    });

    it('MANAGER has supervisory, configuration, and approval permissions', () => {
      const allowedManagerPerms = [
        'order:create',
        'order:cancel',
        'order:view',
        'inventory:view',
        'adjust:approve',
        'adjust:approve_high',
        'config:view',
        'config:weights',
        'config:thresholds',
        'audit:view',
        'audit:verify',
        'audit:export',
        'kpi:view',
        'user:manage',
      ];

      for (const perm of allowedManagerPerms) {
        expect(
          can({ role: 'MANAGER' }, perm),
          `MANAGER should have supervisory perm "${perm}"`
        ).toBe(true);
      }
    });

    it('OPERATOR cannot access order creation, cancellation, or adjustment approval', () => {
      const forbiddenOperatorPerms = [
        'order:create',
        'order:cancel',
        'adjust:approve',
        'adjust:approve_high',
        'config:weights',
        'config:thresholds',
        'user:manage',
      ];

      for (const perm of forbiddenOperatorPerms) {
        expect(
          can({ role: 'OPERATOR' }, perm),
          `OPERATOR should NOT have perm "${perm}"`
        ).toBe(false);
      }
    });

    it('OPERATOR has inbound, putaway, relocate, count, and task claim permissions', () => {
      const allowedOperatorPerms = [
        'inbound:receive',
        'putaway:execute',
        'relocate:execute',
        'count:execute',
        'adjust:request',
        'damage:flag',
        'exception:raise',
        'floortask:claim',
        'inventory:view',
        'rtv:execute',
      ];

      for (const perm of allowedOperatorPerms) {
        expect(
          can({ role: 'OPERATOR' }, perm),
          `OPERATOR should have perm "${perm}"`
        ).toBe(true);
      }
    });

    it('PICKER has narrow mission claiming and picking execution permissions only', () => {
      const allowedPickerPerms = [
        'mission:claim',
        'pick:execute',
        'putback:execute',
        'exception:raise',
        'floortask:claim_pick',
      ];

      for (const perm of allowedPickerPerms) {
        expect(
          can({ role: 'PICKER' }, perm),
          `PICKER should have perm "${perm}"`
        ).toBe(true);
      }

      const forbiddenPickerPerms = [
        'inbound:receive',
        'pack:execute',
        'dispatch:handover',
        'order:create',
        'order:cancel',
        'inventory:view',
        'audit:view',
        'config:view',
      ];

      for (const perm of forbiddenPickerPerms) {
        expect(
          can({ role: 'PICKER' }, perm),
          `PICKER should NOT have perm "${perm}"`
        ).toBe(false);
      }
    });

    it('STAFF can pack and hand over dispatch, but cannot pick or alter warehouse stock', () => {
      const allowedStaffPerms = [
        'pack:execute',
        'repick:request',
        'exception:raise',
        'dispatch:view',
        'dispatch:handover',
        'rto:process',
      ];

      for (const perm of allowedStaffPerms) {
        expect(
          can({ role: 'STAFF' }, perm),
          `STAFF should have perm "${perm}"`
        ).toBe(true);
      }

      const forbiddenStaffPerms = [
        'pick:execute',
        'inbound:receive',
        'putaway:execute',
        'relocate:execute',
        'count:execute',
        'order:create',
        'order:cancel',
        'adjust:approve',
      ];

      for (const perm of forbiddenStaffPerms) {
        expect(
          can({ role: 'STAFF' }, perm),
          `STAFF should NOT have perm "${perm}"`
        ).toBe(false);
      }
    });
  });

  describe('can() helper behaviour', () => {
    it('returns false for null or undefined user', () => {
      expect(can(null, 'order:create')).toBe(false);
      expect(can(undefined, 'order:create')).toBe(false);
    });

    it('returns false for empty object or invalid role', () => {
      expect(can({}, 'order:create')).toBe(false);
      expect(can({ role: 'UNKNOWN' as Role }, 'order:create')).toBe(false);
    });

    it('prefers explicit permissions array when present on user object', () => {
      // User with role MANAGER but overridden restricted permissions
      const restrictedManager = { role: 'MANAGER' as Role, permissions: ['order:view'] };
      expect(can(restrictedManager, 'order:view')).toBe(true);
      expect(can(restrictedManager, 'order:create')).toBe(false);

      // User with empty permissions array has no permissions
      const strippedUser = { role: 'MANAGER' as Role, permissions: [] };
      expect(can(strippedUser, 'order:view')).toBe(false);
    });

    it('falls back to ROLE_PERMISSIONS when permissions array is omitted', () => {
      expect(can({ role: 'PICKER' }, 'mission:claim')).toBe(true);
      expect(can({ role: 'PICKER' }, 'order:view')).toBe(false);
    });
  });
});
