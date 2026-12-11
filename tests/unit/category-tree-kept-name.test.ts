import { describe, expect, it } from 'vitest';

import type { TreeActionState } from '@/app/admin/(shell)/arbol/actions';
import { CREATE_GROUP_FORM, createCategoryForm, nextKept, renameForm, type TreeOrigin } from '@/components/admin/CategoryTreeSlot';

// T-562.2: after any answer but a success, the sent form's name is kept exactly as typed; a success clears it; an
// answer to another form leaves it; a form with no name sets nothing (02-ux § State table, 03-design § #562).

const addA: TreeOrigin = { form: 'create-category', groupId: 1 };
const addB: TreeOrigin = { form: 'create-category', groupId: 2 };
const addGroup: TreeOrigin = { form: 'create-group' };
const rename7: TreeOrigin = { form: 'rename', id: 7 };
const typed = '  Pastillas de freno ';

const failed: TreeActionState = { status: 'failed' };
const gone: TreeActionState = { status: 'gone' };
const created = { status: 'created', kind: 'category', id: 9, name: 'X', slug: 'x', groupId: 1, groupName: 'G' } as unknown as TreeActionState;
const createdGroup = { status: 'created', kind: 'group', id: 9, name: 'X', slug: 'x', groupId: null, groupName: null } as unknown as TreeActionState;
const refused = { status: 'refused_name', reason: 'name_taken', typed, slug: 'x', holder: null } as unknown as TreeActionState;
const renamed = { status: 'renamed', id: 7, from: 'a', to: 'b', slug: 'b' } as unknown as TreeActionState;
const unchanged = { status: 'unchanged', id: 7, change: 'name', name: 'a' } as unknown as TreeActionState;

describe('nextKept', () => {
  it.each([
    ['failed', failed],
    ['gone', gone],
    ['refused name', refused],
    ['a result that is not an answer', null],
  ])('keeps the add-category name exactly as typed after %s', (_label, result) => {
    expect(nextKept({}, addA, typed, result)).toEqual({ [createCategoryForm(1)]: typed });
  });

  it('keeps the add-group and rename names after a failure', () => {
    expect(nextKept({}, addGroup, typed, failed)).toEqual({ [CREATE_GROUP_FORM]: typed });
    expect(nextKept({}, rename7, typed, gone)).toEqual({ [renameForm(7)]: typed });
  });

  it('keeps spaces only', () => {
    expect(nextKept({}, addA, '   ', refused)).toEqual({ [createCategoryForm(1)]: '   ' });
  });

  it('clears the sent form on a success', () => {
    expect(nextKept({ [createCategoryForm(1)]: 'a' }, addA, 'a', created)).toEqual({});
    expect(nextKept({ [CREATE_GROUP_FORM]: 'a' }, addGroup, 'a', createdGroup)).toEqual({});
    expect(nextKept({ [renameForm(7)]: 'b' }, rename7, 'b', renamed)).toEqual({});
    expect(nextKept({ [renameForm(7)]: 'a' }, rename7, 'a', unchanged)).toEqual({});
  });

  it('leaves the names of other forms as they are', () => {
    const before = { [createCategoryForm(1)]: 'uno', [renameForm(7)]: 'siete' };
    expect(nextKept(before, addB, 'dos', created)).toEqual(before);
    expect(nextKept(before, addB, 'dos', failed)).toEqual({ ...before, [createCategoryForm(2)]: 'dos' });
    expect(nextKept(before, { form: 'reorder', id: 7 }, null, { status: 'failed' })).toEqual(before);
  });

  it('sets nothing for a form with no name, or no known origin', () => {
    expect(nextKept({}, addA, null, failed)).toEqual({});
    expect(nextKept({}, null, typed, failed)).toEqual({});
  });
});
