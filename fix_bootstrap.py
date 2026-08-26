import re

for filename in [
    r'd:\Personal Projects\Task-Based TimeTable\static\js\scheduler-ui.js',
]:
    with open(filename, 'r', encoding='utf-8') as f:
        content = f.read()

    content = re.sub(
        r"new bootstrap\.Modal\(document\.getElementById\('([^']+)'\)\)\.show\(\)",
        lambda m: f"openModal('{m.group(1)}')",
        content
    )
    content = re.sub(
        r"const modal = new bootstrap\.Modal\(document\.getElementById\('([^']+)'\)\);\s*\n?\s*modal\.show\(\);?",
        lambda m: f"openModal('{m.group(1)}');",
        content
    )
    content = re.sub(
        r"const modal = new bootstrap\.Modal\(modalEl\);\s*\n?\s*modal\.show\(\);?",
        "openModal(modalEl.id);",
        content
    )
    content = re.sub(
        r"new bootstrap\.Modal\(modalEl\)\.show\(\)",
        "openModal(modalEl.id)",
        content
    )
    content = re.sub(
        r"const modal = bootstrap\.Modal\.getInstance\(document\.getElementById\('([^']+)'\)\);\s*\n?\s*if \(modal\) modal\.hide\(\);?",
        lambda m: f"closeModal('{m.group(1)}');",
        content
    )
    content = re.sub(
        r"const modal = bootstrap\.Modal\.getInstance\(modalEl\);\s*\n?\s*if \(modal\) modal\.hide\(\);?",
        "closeModal(modalEl.id);",
        content
    )
    content = re.sub(
        r"bootstrap\.Modal\.getInstance\(document\.getElementById\('([^']+)'\)\)\.hide\(\)",
        lambda m: f"closeModal('{m.group(1)}')",
        content
    )
    content = re.sub(
        r"bootstrap\.Modal\.getInstance\(modalEl\)\.hide\(\)",
        "closeModal(modalEl.id)",
        content
    )

    with open(filename, 'w', encoding='utf-8') as f:
        f.write(content)

    remaining = [f"L{i+1}: {l.strip()}" for i, l in enumerate(content.split('\n'))
                 if ('new bootstrap.Modal' in l or 'bootstrap.Modal.getInstance' in l)
                 and 'openModal' not in l and 'closeModal' not in l]
    print(f"\n{filename}:")
    if remaining:
        for r in remaining:
            print(" ", r)
    else:
        print("  All replaced successfully!")
