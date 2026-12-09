#!/usr/bin/env python3
"""Checks the cocktail library: unique keys, and that every recipe carries story, tips, pairing and twists.

Usage: python3 scripts/check-cocktails.py [file ...]   (files to check for rich fields; default: all)
       python3 scripts/check-cocktails.py --keys        (print every cocktail key and name, to avoid duplicates)
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'lib'
LIB = sorted((ROOT / 'cocktailLibrary').glob('*.ts'))
CORE = ROOT / 'cocktails.ts'

def recipes(path: pathlib.Path):
    text = path.read_text()
    if path == CORE:
        text = text.split('const CORE: Cocktail[] = [', 1)[1].split('\n];', 1)[0]
        starts = [(m.start(), m.group(1), m.group(2)) for m in re.finditer(r"(?m)^  \{ key: '([a-z0-9-]+)', name: '((?:[^'\\]|\\.)*)'", text)]
    else:
        starts = [(m.start(), m.group(1), m.group(2)) for m in re.finditer(r"\bdrink\(\s*'([a-z0-9-]+)',\s*'((?:[^'\\]|\\.)*)'", text)]
    for i, (pos, key, name) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else len(text)
        yield key, name, text[pos:end]

STRING = r"'((?:[^'\\]|\\.)*)'"

def method_steps(path, body):
    """The method's steps: the core list names it; in drink() it's the array right after the ingredients."""
    if path == CORE:
        found = re.search(r'method: \[(.*?)\],\s*(?:garnish|story|description|\w+:)', body, re.S)
    else:
        found = re.search(r"\],\s*\[\s*((?:" + STRING + r"\s*,?\s*)+)\]\s*,\s*(?:'|null)", body, re.S)
    return re.findall(STRING, found.group(1)) if found else None

def main():
    files = [CORE, *[p for p in LIB if p.name not in ('build.ts', 'index.ts')]]
    seen, names, problems, total = {}, {}, [], 0
    if '--keys' in sys.argv:
        for path in files:
            for key, name, _ in recipes(path):
                print(f'{key}\t{name}\t{path.name}')
        return
    wanted = {pathlib.Path(a).resolve() for a in sys.argv[1:]}
    for path in files:
        count = 0
        for key, name, body in recipes(path):
            count += 1
            if key in seen:
                problems.append(f'duplicate key {key!r} in {path.name} and {seen[key]}')
            seen[key] = path.name
            low = re.sub(r'[^a-z0-9]', '', name.lower())
            if low in names and names[low] != key:
                problems.append(f'duplicate name {name!r} ({key} in {path.name}, {names[low]})')
            names[low] = key
            if not wanted or path.resolve() in wanted:
                for field in ('story', 'tips', 'pairing', 'twists', 'prep', 'batch'):
                    if not re.search(rf'\b{field}:', body):
                        problems.append(f'{path.name}: {key} has no {field}')
                for field, least in (('tips', 5), ('twists', 3), ('prep', 2)):
                    found = re.search(rf'\b{field}: \[(.*?)\]', body, re.S)
                    if found and len(re.findall(r"'(?:[^'\\]|\\.)+'", found.group(1))) < least:
                        problems.append(f'{path.name}: {key} has fewer than {least} {field}')
                steps = method_steps(path, body)
                if steps is not None and len(steps) < 6:
                    problems.append(f'{path.name}: {key} has only {len(steps)} method steps (want 6 to 10)')
                for step in steps or []:
                    if len(step) > 230:
                        problems.append(f'{path.name}: {key} has a step over 230 characters')
        total += count
        print(f'{path.name:16} {count}')
    print(f'{"total":16} {total}')
    for problem in problems:
        print('PROBLEM:', problem)
    sys.exit(1 if problems else 0)

main()
