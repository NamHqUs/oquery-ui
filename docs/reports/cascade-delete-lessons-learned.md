# Cascade delete: lessons learned

Date: 2026-12-01
Area: result-grid delete preview and execution (`ResultGridService`)

## Summary

Deleting `School` in the Unit Test domain failed with `Cascade delete relation cycle detected at entity 'User'.`
The fix replaced the name-based cascade with a row-based cascade. A follow-up bug then made a self-relation walk
the wrong direction: deleting one user previewed their managers instead of their reports.

## What went wrong

1. **The cascade walked relation metadata by entity name.** It threw on the first repeated entity, so any cycle
   stopped the preview before any data was read.
2. **The preview listed entity names, not rows.** Users could not see which records would be deleted.
3. **Removing the cycle guard exposed an untested path.** A `User` self-relation had always stopped at the cycle
   check. Once the traversal ran to completion, the relation direction was wrong.
4. **The relation direction was assumed.** The code treated `SourceEntity` as the child. For `User.Manager`
   (`ManagerId` -> `Id`) and `User.Members` (`Id` -> `ManagerId`), the source side is the key, so the child is the target.

## Collection vs lookup (the core concept)

| Term | Holds the foreign key? | Cardinality from this entity | Example (`User`) | Delete behavior |
| --- | --- | --- | --- | --- |
| **Lookup** | Yes (fields are not the primary key) | many-to-one: each row points to one parent | `Manager` (`ManagerId` -> `Id`), `School` (`SchoolId` -> `School.Id`) | Never cascade. Deleting a user must not delete its manager or school. |
| **Collection** | No (fields are the primary key) | one-to-many: one row has many children | `Members` (`Id` -> `ManagerId`) | Cascade. Deleting a user removes the rows that reference it. |

The codebase already encodes this rule:

- `ProjectMetadataResolver` gives the foreign-key holder a `Lookup` relation and the referenced side a `Collection` relation.
- `ResultGridService.FindLookupRelation` and `IsLookupKey` accept a lookup only when the foreign-key fields are not the primary key.
- `OrientRelation` (cascade) derives the same child side: the foreign-key holder.

Mistake: the cascade followed `Manager` (a lookup) as if it were `Members` (a collection). It deleted the managers.

## Prevention (how this is kept from happening again)

1. **One source of truth for relation roles.** `RelationClassifier.Apply` in
   `oquery/src/OQuery.Abstracts/Metadata/RelationClassifier.cs` is the only code that assigns `Lookup` and `Collection`.
   Both `ProjectMetadataResolver` (production) and the core test loader `MetadataLoader` call it. The cascade and lookup
   logic read `Relation.Type` from that metadata. No feature may re-derive roles from raw `RelationDto` fields.
2. **Cascade follows collections only.** `ResultGridService` builds cascade edges from `RelationType.Collection`.
   Lookups are never deleted.
3. **Guard tests for each relation shape.** Self-relation, lookup from a child, and a true two-way cycle each have a
   test in `ResultGridServiceTests.cs`. A reversed direction fails at least one of them.
4. **Core tests cover the rule itself.** `oquery/src/OQuery.UnitTest/Tests/Metadata/RelationClassifierTests.cs` checks
   the foreign-key holder gets the lookup, a reversed declaration is flipped, and a self-relation splits into a
   manager lookup and a members collection.
5. **Repository rule.** The stored memory states that a relation's child side is its foreign-key side, and that
   relation direction must be taken from metadata before traversal.
6. **Review checklist for any relation-related change:**
   - Which side holds the foreign key, and is it a lookup or a collection?
   - Does this code path follow lookups? If so, why?
   - Is there a test with real rows for this relation shape?
   - Did the change remove a guard? If so, what path did that guard hide?

## Lessons

- **A relation's child is its foreign-key side.** The child is the side whose fields are not the primary key. Do not
  assume `SourceEntity` is the child. The same rule already exists in the lookup code (`IsLookupKey`), and the cascade
  now uses it through `OrientRelation`.
- **When removing a guard, test the path it was hiding.** The cycle check masked the self-relation path. Test every
  relation shape (self, FK on source, FK on target) before relying on the traversal.
- **Test against real rows.** Mocked connections cannot show a wrong join direction. The regression test seeds a real
  SQLite table and checks the rows that come back.
- **Verify the preview before confirming a delete.** The preview dialog is what exposed this bug. Check that every
  listed row is one you expect to lose before pressing `Delete all`.
- **Keep a single source of truth for relation direction.** Lookup and cascade logic currently decide direction
  separately. Consolidating them would remove one way for the bug to return.

## Regression coverage

| Test | File | Protects |
| --- | --- | --- |
| `PreviewDeleteTerminatesOnRelationCycleAndListsEachRecordOnce` | `ResultGridServiceTests.cs` | Cycles end; each record appears once |
| `DeleteRemovesExactlyTheRecordsOfTheCycleReadOnce` | `ResultGridServiceTests.cs` | Delete removes the previewed records only |
| `PreviewDeleteFollowsSelfRelationToReportsNotToManager` | `ResultGridServiceTests.cs` | Self-relation follows reports, not managers |
| `PreviewDeleteDoesNotCascadeThroughLookup` | `ResultGridServiceTests.cs` | Deleting a child never deletes its lookup parent |

## Follow-ups

- Keep the single source of truth for relation direction, as the prevention section describes. The cascade and lookup
  now both read `Relation.Type` from metadata.
- Add the same relation shapes to the frontend preview tests.
- Decide how the delete should execute when a true cycle has rows and the database enforces foreign keys.

## Related

- [Implementation design: result grid](../design/result-grid-redesign.md)
- [Grid implementation tracking](./oquery-editor-grid-implementation-tracking.md)
- Code: [ResultGridService.cs](../../src/OQuery.UI/Services/ResultGridService.cs)
