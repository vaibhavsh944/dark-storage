import { describe, it, expect } from 'vitest';
import {
  transition,
  allowedEvents,
  StateError,
  type Machine,
} from '@dark-storage/shared';

describe('Phase 1: Shared State Machine Unit Tests', () => {
  describe('ORDER state machine', () => {
    it('executes the normal linear order lifecycle', () => {
      let current = 'DRAFT';
      current = transition('ORDER', current, 'assign').to;
      expect(current).toBe('ASSIGNED');

      current = transition('ORDER', current, 'start_pick').to;
      expect(current).toBe('PICKING');

      current = transition('ORDER', current, 'pick_complete').to;
      expect(current).toBe('PICKED');

      current = transition('ORDER', current, 'open_pack').to;
      expect(current).toBe('PACKING');

      current = transition('ORDER', current, 'pack_complete').to;
      expect(current).toBe('PACKED');

      current = transition('ORDER', current, 'handover').to;
      expect(current).toBe('DISPATCHED');
    });

    it('allows assignment from RESERVED status', () => {
      const res = transition('ORDER', 'RESERVED', 'assign');
      expect(res.to).toBe('ASSIGNED');
    });

    it('allows repick from PACKING back to PICKING', () => {
      const res = transition('ORDER', 'PACKING', 'repick');
      expect(res.to).toBe('PICKING');
    });

    it('allows unassigning from ASSIGNED and PICKING back to RESERVED', () => {
      expect(transition('ORDER', 'ASSIGNED', 'unassign').to).toBe('RESERVED');
      expect(transition('ORDER', 'PICKING', 'unassign').to).toBe('RESERVED');
    });

    it('allows cancellation before dispatch from all pre-dispatch states', () => {
      const cancelableStates = ['DRAFT', 'RESERVED', 'ASSIGNED', 'PICKING', 'PICKED', 'PACKING', 'PACKED'];
      for (const st of cancelableStates) {
        const res = transition('ORDER', st, 'cancel');
        expect(res.to).toBe('CANCELLED');
      }
    });

    it('returns allowed events accurately', () => {
      expect(allowedEvents('ORDER', 'DRAFT')).toEqual(['assign', 'cancel']);
      expect(allowedEvents('ORDER', 'DISPATCHED')).toEqual([]);
    });
  });

  describe('MISSION state machine', () => {
    it('executes normal mission lifecycle', () => {
      let current = 'CREATED';
      current = transition('MISSION', current, 'claim').to;
      expect(current).toBe('ASSIGNED');

      current = transition('MISSION', current, 'first_scan').to;
      expect(current).toBe('IN_PROGRESS');

      current = transition('MISSION', current, 'complete').to;
      expect(current).toBe('COMPLETED');
    });

    it('allows release/lease-expiry to return mission to CREATED', () => {
      expect(transition('MISSION', 'ASSIGNED', 'release').to).toBe('CREATED');
      expect(transition('MISSION', 'IN_PROGRESS', 'release').to).toBe('CREATED');
    });

    it('allows Manager force-unassign to return mission to CREATED', () => {
      expect(transition('MISSION', 'ASSIGNED', 'force_unassign').to).toBe('CREATED');
      expect(transition('MISSION', 'IN_PROGRESS', 'force_unassign').to).toBe('CREATED');
    });

    it('allows cancellation of mission from CREATED, ASSIGNED, IN_PROGRESS', () => {
      expect(transition('MISSION', 'CREATED', 'cancel').to).toBe('CANCELLED');
      expect(transition('MISSION', 'ASSIGNED', 'cancel').to).toBe('CANCELLED');
      expect(transition('MISSION', 'IN_PROGRESS', 'cancel').to).toBe('CANCELLED');
    });
  });

  describe('PICK_STOP state machine', () => {
    it('executes sequential 3-step scan: Bin -> Item -> Tote -> DONE', () => {
      let current = 'PENDING';
      current = transition('PICK_STOP', current, 'scan_bin').to;
      expect(current).toBe('BIN_OK');

      current = transition('PICK_STOP', current, 'scan_item').to;
      expect(current).toBe('ITEM_OK');

      current = transition('PICK_STOP', current, 'scan_tote').to;
      expect(current).toBe('DONE');
    });

    it('allows short pick from PENDING, BIN_OK, ITEM_OK', () => {
      expect(transition('PICK_STOP', 'PENDING', 'short').to).toBe('SHORT');
      expect(transition('PICK_STOP', 'BIN_OK', 'short').to).toBe('SHORT');
      expect(transition('PICK_STOP', 'ITEM_OK', 'short').to).toBe('SHORT');
    });

    it('allows reroute from PENDING, BIN_OK, ITEM_OK', () => {
      expect(transition('PICK_STOP', 'PENDING', 'reroute').to).toBe('CANCELLED');
      expect(transition('PICK_STOP', 'BIN_OK', 'reroute').to).toBe('CANCELLED');
      expect(transition('PICK_STOP', 'ITEM_OK', 'reroute').to).toBe('CANCELLED');
    });
  });

  describe('EXCEPTION state machine', () => {
    it('executes exception count and resolution workflows', () => {
      // Direct resolve without count
      expect(transition('EXCEPTION', 'OPEN', 'resolve').to).toBe('RESOLVED');

      // Request count workflow
      let current = 'OPEN';
      current = transition('EXCEPTION', current, 'request_count').to;
      expect(current).toBe('COUNT_REQUESTED');

      current = transition('EXCEPTION', current, 'count_done').to;
      expect(current).toBe('COUNT_SUBMITTED');

      current = transition('EXCEPTION', current, 'resolve').to;
      expect(current).toBe('RESOLVED');
    });
  });

  describe('ADJUSTMENT state machine', () => {
    it('supports single-manager approval for low value adjustment', () => {
      expect(transition('ADJUSTMENT', 'PENDING_MANAGER', 'approve_low').to).toBe('APPLIED');
    });

    it('supports dual-manager approval for high value adjustment', () => {
      let current = 'PENDING_MANAGER';
      current = transition('ADJUSTMENT', current, 'approve_high_step1').to;
      expect(current).toBe('PENDING_SECOND_MANAGER');

      current = transition('ADJUSTMENT', current, 'approve_high_step2').to;
      expect(current).toBe('APPLIED');
    });

    it('supports rejection at step 1 or step 2', () => {
      expect(transition('ADJUSTMENT', 'PENDING_MANAGER', 'reject').to).toBe('REJECTED');
      expect(transition('ADJUSTMENT', 'PENDING_SECOND_MANAGER', 'reject').to).toBe('REJECTED');
    });

    it('supports cancellation by requester in PENDING_MANAGER', () => {
      expect(transition('ADJUSTMENT', 'PENDING_MANAGER', 'cancel').to).toBe('CANCELLED');
    });
  });

  describe('FLOOR_TASK state machine', () => {
    it('executes task lifecycle: OPEN -> CLAIMED -> IN_PROGRESS -> DONE', () => {
      let current = 'OPEN';
      current = transition('FLOOR_TASK', current, 'claim').to;
      expect(current).toBe('CLAIMED');

      current = transition('FLOOR_TASK', current, 'start').to;
      expect(current).toBe('IN_PROGRESS');

      current = transition('FLOOR_TASK', current, 'complete').to;
      expect(current).toBe('DONE');
    });

    it('allows direct complete from CLAIMED', () => {
      expect(transition('FLOOR_TASK', 'CLAIMED', 'complete').to).toBe('DONE');
    });

    it('allows release from CLAIMED or IN_PROGRESS back to OPEN', () => {
      expect(transition('FLOOR_TASK', 'CLAIMED', 'release').to).toBe('OPEN');
      expect(transition('FLOOR_TASK', 'IN_PROGRESS', 'release').to).toBe('OPEN');
    });

    it('allows cancellation from OPEN, CLAIMED, IN_PROGRESS', () => {
      expect(transition('FLOOR_TASK', 'OPEN', 'cancel').to).toBe('CANCELLED');
      expect(transition('FLOOR_TASK', 'CLAIMED', 'cancel').to).toBe('CANCELLED');
      expect(transition('FLOOR_TASK', 'IN_PROGRESS', 'cancel').to).toBe('CANCELLED');
    });
  });

  describe('Invalid transition rejections (StateError)', () => {
    const invalidTransitions: Array<{
      machine: Machine;
      from: string;
      event: string;
      desc: string;
    }> = [
      {
        machine: 'ORDER',
        from: 'DISPATCHED',
        event: 'cancel',
        desc: 'cannot cancel an already dispatched order',
      },
      {
        machine: 'ORDER',
        from: 'DRAFT',
        event: 'pack_complete',
        desc: 'cannot skip straight to pack complete from draft',
      },
      {
        machine: 'ORDER',
        from: 'CANCELLED',
        event: 'assign',
        desc: 'cannot assign a cancelled order',
      },
      {
        machine: 'ORDER',
        from: 'DISPATCHED',
        event: 'open_pack',
        desc: 'cannot pack a dispatched order',
      },
      {
        machine: 'MISSION',
        from: 'COMPLETED',
        event: 'claim',
        desc: 'cannot reclaim a completed mission',
      },
      {
        machine: 'MISSION',
        from: 'CREATED',
        event: 'complete',
        desc: 'cannot complete a mission without claiming and starting it',
      },
      {
        machine: 'MISSION',
        from: 'CANCELLED',
        event: 'claim',
        desc: 'cannot claim a cancelled mission',
      },
      {
        machine: 'PICK_STOP',
        from: 'PENDING',
        event: 'scan_item',
        desc: 'cannot scan item before bin is confirmed (Bin -> Item -> Tote)',
      },
      {
        machine: 'PICK_STOP',
        from: 'PENDING',
        event: 'scan_tote',
        desc: 'cannot scan tote before bin and item are confirmed',
      },
      {
        machine: 'PICK_STOP',
        from: 'DONE',
        event: 'scan_bin',
        desc: 'cannot scan bin on a completed pick stop',
      },
      {
        machine: 'EXCEPTION',
        from: 'COUNT_REQUESTED',
        event: 'resolve',
        desc: 'cannot resolve exception while count is pending',
      },
      {
        machine: 'EXCEPTION',
        from: 'RESOLVED',
        event: 'request_count',
        desc: 'cannot request count on a resolved exception',
      },
      {
        machine: 'ADJUSTMENT',
        from: 'APPLIED',
        event: 'reject',
        desc: 'cannot reject an already applied adjustment',
      },
      {
        machine: 'ADJUSTMENT',
        from: 'APPLIED',
        event: 'approve_low',
        desc: 'cannot approve an already applied adjustment',
      },
      {
        machine: 'FLOOR_TASK',
        from: 'DONE',
        event: 'start',
        desc: 'cannot start a done floor task',
      },
      {
        machine: 'FLOOR_TASK',
        from: 'OPEN',
        event: 'complete',
        desc: 'cannot complete a floor task before claiming it',
      },
    ];

    it(`rejects at least 12 invalid transitions with StateError (tested ${invalidTransitions.length})`, () => {
      expect(invalidTransitions.length).toBeGreaterThanOrEqual(12);

      for (const t of invalidTransitions) {
        expect(
          () => transition(t.machine, t.from, t.event),
          `Expected ${t.machine}:${t.from} + ${t.event} to throw StateError (${t.desc})`
        ).toThrow(StateError);
      }
    });

    it('attaches 409 status and helpful details to StateError', () => {
      try {
        transition('ORDER', 'DISPATCHED', 'cancel');
        expect.unreachable('Should have thrown StateError');
      } catch (err: any) {
        expect(err).toBeInstanceOf(StateError);
        expect(err.httpStatus).toBe(409);
        expect(err.code).toBe('STATE_CONFLICT');
        expect(err.details).toBeDefined();
        expect(err.details.machine).toBe('ORDER');
        expect(err.details.from).toBe('DISPATCHED');
        expect(err.details.event).toBe('cancel');
      }
    });
  });
});
