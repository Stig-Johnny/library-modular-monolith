import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { csharpSurface, repositoryMap } from './repo-map.ts'

test('the C# index distinguishes declarations from strings and hides members of internal types', () => {
  const example = [
    'public sealed class Example',
    '{',
    '    public string Name => "public class Fake";',
    '}',
    'public interface Reader',
    '{',
    '    T Read<T>(string text);',
    '}',
    'public record Sample(IReadOnlyDictionary<string, int> Entries, bool Enabled = false);',
    'public record Page<T>(T Item);',
    'public record struct Point(int X);',
    'internal class Hidden',
    '{',
    '    public void Detail() {}',
    '}',
  ].join('\n')
  assert.deepEqual(csharpSurface(example), ['Enabled', 'Entries', 'Example', 'Item', 'Name', 'Page', 'Point', 'Read', 'Reader', 'Sample', 'X'])
})

test('the checked-in map leads from both ports to the same duplicate-hold scenario', () => {
  const repo = path.resolve(import.meta.dirname, '../..')
  const map = repositoryMap(repo)
  assert.equal(map, readFileSync(path.join(repo, 'docs/repo-map.md'), 'utf8'))
  assert.match(map, /generator version \d+\) from input sha256 [a-f0-9]{64}/)
  assert.match(map, /\*\*S18\*\*[^\n]*duplicate-hold\.test\.ts[^\n]*DuplicateHoldTests\.cs/)
  assert.match(map, /\[main.ts\][^\n]*`createLibrary`/)
  assert.match(map, /Library\/Main.cs[^\n]*`CreateLibrary`/)
})
