"""Private, content-addressed desktop releases. Never follow a library during removal."""
from contextlib import ExitStack, contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import posixpath
import re
import shutil
import stat
import subprocess
import tempfile

LINKS = {"kessho": "current/tools/desktop", "kessho-reader": "current/build/kessho"}
# Bump before a release starts writing fields an earlier writer cannot retain.
# The root link also prevents a prototype installer from rolling back this tree.
WRITER = "tools/writer-format"
WRITER_LINK = "writer-format"
FORMAT = b"kessho.desktop-writer/1\n"
MANIFEST = "kessho-files.json"
BACKUP = ".kessho-backup.json"
LIBRARIES = ((".kessho-projects", ".kessho-project-key"),
             (".kessho-workshop", ".kessho-workshop-key"))
RECALL = ".kessho-recall"
RELEASE = re.compile(r"release-[a-f0-9]{64}")
# SHA-256 of sorted "digest  relative/path\n" rows for just the local runtime
# subset. Recheck these pins after an intentional npm lockfile change.
NPM = {
    "playwright": "82c5a4fb9a2f6cac18469201cb970f97457908383bbdf262854208f7d86ddbe9",
    "playwright-core": "33e3a426a376415617303e658229a10b487c7f71effa90e06d31780e1720528f",
    "three": "e640f02b95f3ab726e8ee6b2b255d9ae34c66d36c790b2c90a19b443581d63cf",
}


def require(check, message="Unexpected program files. Keep the directory intact and inspect it before retrying."):
    if not check:
        raise ValueError(message)


def destination(prefix):
    require(prefix.is_absolute() and prefix == prefix.resolve() and prefix != Path("/")
            and not any(part.startswith(".kessho-") for part in prefix.parts),
            "Choose an absolute program path without links, separate from the project library.")
    parent = prefix.parent.stat()
    require(parent.st_uid == os.getuid() and not parent.st_mode & 0o022,
            "Choose an existing parent directory you own without group or public write access.")


def private(path):
    info = path.lstat()
    require(info.st_uid == os.getuid() and stat.S_ISDIR(info.st_mode) and not info.st_mode & 0o077,
            "Expected an owned, private desktop directory.")


@contextmanager
def lock(prefix, mode=fcntl.LOCK_EX):
    private(prefix)
    fd = os.open(prefix, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        try:
            fcntl.flock(fd, mode | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ValueError("Desktop in use. Close open windows or wait for maintenance to finish.") from exc
        require(os.path.samestat(prefix.lstat(), os.fstat(fd)), "Directory changed while locking. Retry.")
        yield fd
    finally:
        os.close(fd)


def copy_record(source, path, target, *, key=False):
    # Read opaque bytes only. Never replay, repair or re-sign saved records.
    before = (source / path).lstat()
    require(stat.S_ISREG(before.st_mode), "Only regular records are supported. Check links and special files.")
    fd = os.open(source / path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as data:
        info = os.fstat(fd)
        require(os.path.samestat(before, info) and info.st_uid == os.getuid() and info.st_nlink == 1
                and not info.st_mode & 0o077 and (not key or info.st_size == 32),
                "Expected a private regular record or a complete 32-byte key.")
        digest = hashlib.sha256()
        with (target / path).open("xb+") as output:
            while chunk := data.read(1024 * 1024):
                digest.update(chunk)
                output.write(chunk)
            output.seek(0)
            require(hashlib.file_digest(output, "sha256").digest() == digest.digest(), "Copied bytes differ.")
        require(os.fstat(fd).st_ctime_ns == info.st_ctime_ns, "Record changed during copy. Retry.")
    return digest.hexdigest()


def copy_libraries(source, target, restore):
    destination(target)
    require(source == source.resolve(strict=True) and not target.is_relative_to(source),
            "Select an absolute private library and a separate, new destination without links.")
    private(source)
    require(not os.path.lexists(target), "Use a fresh destination. Existing libraries are never replaced.")
    names = {entry.name for entry in source.iterdir()}
    require(restore == (BACKUP in names), "Use backup on a library or restore on a complete snapshot.")
    with ExitStack() as stack:
        pairs = []
        for folder, key in LIBRARIES:
            require((folder in names) == (key in names), "Missing library or signing key. Preserve the originals.")
            if folder in names:
                stack.enter_context(lock(source / folder, fcntl.LOCK_SH))
                pairs.append((folder, key))
        if RECALL in names:
            require(".kessho-project-key" in names, "Recall requires the matching project library and key.")
            stack.enter_context(lock(source / RECALL, fcntl.LOCK_SH))
            pairs.append((RECALL, None))
        require(pairs, "No signed project or Workshop library found.")
        stage = stack.enter_context(tempfile.TemporaryDirectory(dir=target.parent, prefix=".kessho-copy-"))
        copy = Path(stage) / "library"
        copy.mkdir()
        records = {}
        for folder, key in pairs:
            if key:
                records[key] = copy_record(source, key, copy, key=True)
            (copy / folder).mkdir()
            for item in (source / folder).iterdir():
                path = item.relative_to(source)
                records[str(path)] = copy_record(source, path, copy)
        # Never take paths from a supplied manifest. Compare a fresh inventory.
        manifest = encode({"schema": "kessho.desktop-backup/1", "folders": [f for f, _ in pairs], "sha256": records})
        if restore:
            marker = source / BACKUP
            info = marker.lstat()
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
                    and not info.st_mode & 0o077 and info.st_size == len(manifest)
                    and marker.read_bytes() == manifest, "Snapshot differs from its inventory. Restore stopped.")
        else:
            (copy / BACKUP).write_bytes(manifest)
        require(names == {entry.name for entry in source.iterdir()}, "Library changed during copy. Retry.")
        require(not os.path.lexists(target), "Destination already exists.")
        copy.rename(target)
    print("Restored" if restore else "Backed up", "·", ", ".join(folder for folder, _ in pairs),
          "and matching keys ·", target)
    print("Separate exports are excluded. Keep this unencrypted copy private.")


def inventory(root):
    # Derive names from actual entries only. Never use a manifest as a list of deletion paths.
    rows = {}

    def visit(folder):
        private(folder)
        for item in folder.iterdir():
            name = str(item.relative_to(root))
            require(not item.name.startswith(".kessho-"))
            if name == MANIFEST:
                continue
            info = item.lstat()
            if stat.S_ISLNK(info.st_mode):
                require(name == ".local/slicers" and item.readlink().is_absolute())
                rows[name] = ["link", hashlib.sha256(os.fsencode(item.readlink())).hexdigest()]
            elif stat.S_ISDIR(info.st_mode):
                rows[name] = ["dir"]
                visit(item)
            else:
                require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1)
                require(not info.st_mode & 0o7077)
                with item.open("rb") as file:
                    rows[name] = [info.st_mode & 0o777, hashlib.file_digest(file, "sha256").hexdigest()]
    visit(root)
    return rows


def encode(rows):
    return (json.dumps(rows, sort_keys=True, separators=(",", ":")) + "\n").encode()


def release_name(data):
    return "release-" + hashlib.sha256(data).hexdigest()


def verify_release(path):
    require(RELEASE.fullmatch(path.name))
    rows = inventory(path)
    manifest = path / MANIFEST
    info = manifest.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid()
            and not info.st_mode & 0o077)
    data = encode(rows)
    require(release_name(data) == path.name and info.st_size == len(data) and manifest.read_bytes() == data,
            "Program files differ from the installation. Keep them intact and install into a fresh directory.")
    require({"tools/desktop", "build/kessho", "workbench/host.mjs"} <= rows.keys())
    return rows


def layout(prefix):
    names = {path.name for path in prefix.iterdir()}
    releases = names - LINKS.keys() - {"current", WRITER_LINK}
    require(1 <= len(releases) <= 2 and all(RELEASE.fullmatch(name) for name in releases))
    for link, target in LINKS.items():
        require(os.readlink(prefix / link) == target)
    current = os.readlink(prefix / "current")
    require(current in releases)
    rows = {name: verify_release(prefix / name) for name in releases}
    if WRITER in rows[current]:
        require(os.readlink(prefix / WRITER_LINK) == "current/" + WRITER)
    else:
        require(WRITER_LINK not in names)
    return current, rows


def compatible(rows):
    return rows.get(WRITER) == [0o600, hashlib.sha256(FORMAT).hexdigest()]


def discard(root, rows):
    # The tree was verified under an exclusive lock. An unexpected new file
    # will prevent rmdir rather than being swept up by a recursive deletion.
    for name, row in sorted(rows.items(), reverse=True):
        path = root / name
        if row == ["dir"]:
            path.rmdir()
        else:
            path.unlink()
    (root / MANIFEST).unlink()
    root.rmdir()


def switch(prefix, candidate, stage):
    (stage / "next").symlink_to(candidate)
    os.replace(stage / "next", prefix / "current")


def maintain(prefix, action):
    destination(prefix)
    with lock(prefix):
        current, releases = layout(prefix)
        if action == "rollback":
            require(len(releases) == 2, "No other release is installed.")
            candidate, = releases.keys() - {current}
            require(compatible(releases[current]) and compatible(releases[candidate]),
                    "Incompatible project or Workshop writer. Keep this release active. "
                    "Use an older version only with a separate copy of its own library.")
            with tempfile.TemporaryDirectory(dir=prefix.parent) as stage:
                switch(prefix, candidate, Path(stage))
            print("Active ·", candidate)
        else:
            require(action == "remove")
            for name, rows in releases.items():
                discard(prefix / name, rows)
            if WRITER in releases[current]:
                (prefix / WRITER_LINK).unlink()
            for name in (*LINKS, "current"):
                (prefix / name).unlink()
            prefix.rmdir()
            print("Removed the desktop. Projects, Workshop, both keys and external engines were left in place.")


def copy_file(source, target):
    require(source == source.resolve() and source.is_file(), f"Expected a regular source file at {source}.")
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    target.chmod(0o700 if target.name == "desktop" else 0o600)


def payload(root):
    # Public operating guides only. A checkout can also contain private notes.
    guides = ("desktop artifacts setup projects model-import workshop machine-history spools "
              "filament-mapping measurements attempt-replay printer-fit explanations colour "
              "matrix presets orientations painted-handoff parametric-fit path-review "
              "slicer-comparison receipt sources").split()
    for guide in guides:
        yield Path("docs", guide + ".md")
    # These features also ship on source revisions with their respective guides.
    for guide in ("attempt-recall", "eta", "scenarios", "frontier"):
        path = Path("docs", guide + ".md")
        if (root / path).is_file():
            yield path
    yield from map(Path, ["LICENSE", "tools/desktop",
                          "tools/desktop_install.py", "tools/reviewed.sha256", "tools/slicer-presets.sha256",
                          "engine/testdata/worked.txt",
                          ".local/render/inter.woff2", ".local/render/inter-OFL.txt",
                          "workbench/package.json", "workbench/package-lock.json"])
    workbench = root / "workbench"
    for item in workbench.iterdir():
        if item.suffix in {".mjs", ".py"} and not item.name.startswith(("benchmark", "verify-", ".")):
            yield item.relative_to(root)
    for item in (workbench / "ui").iterdir():
        if item.suffix in {".js", ".html", ".css"} and not item.name.startswith("."):
            yield item.relative_to(root)
    yield from vendor_files(root)


def vendor_files(root):
    modules = Path("workbench/node_modules")
    for name in NPM:
        folder = modules / name
        for item in ("package.json", "LICENSE"):
            yield folder / item
        if name == "three":
            yield folder / "build/three.core.js"
            yield folder / "build/three.module.js"
        else:
            for item in ("NOTICE", "ThirdPartyNotices.txt", "index.mjs", "index.js"):
                yield folder / item
    yield modules / "playwright-core/browsers.json"
    # Playwright's in-process JS entry point needs neither the Vite applications
    # and their icon fonts nor the MCP tools, codecs, shell helpers or CLI.
    for name in ("bootstrap.js", "coreBundle.js", "utilsBundle.js", "utilsBundle.js.LICENSE",
                 "serverRegistry.js.LICENSE", "webp_codec.LICENSE"):
        yield modules / "playwright-core/lib" / name


def prepare_guides(target, files):
    for name in files:
        if name.parent != Path("docs"):
            continue
        path = target / name

        def link(match):
            label, url = match.groups()
            if url.startswith(("https://", "http://", "#")):
                return match[0]
            relative = posixpath.normpath(posixpath.join("docs", url.split("#")[0]))
            if Path(relative) in files:
                return match[0]
            return f"{label} (source checkout · {relative})"

        original = path.read_text(encoding="utf-8")
        # Labels can wrap inside a paragraph. Keep the installed links and
        # convert source-only references even if the label spans two lines.
        text = re.sub(r"\[([^\[\]\n]+(?:\n[^\[\]\n]+)*)\]\(([^()\s]+)\)", link, original)
        if text != original:
            path.write_text("> Installed copy. Source-only links are shown as checkout paths.\n\n" + text,
                            encoding="utf-8")
    # This installation has no design-study illustrations or repository metadata.
    pins = target / "tools/reviewed.sha256"
    pins.write_text("".join(row for row in pins.read_text().splitlines(keepends=True)
                            if Path(row.rstrip().partition("  ")[2]) in files))


def verify_vendor(digests):
    for module, expected in NPM.items():
        paths = sorted(key for key in digests if key.startswith(f"workbench/node_modules/{module}/"))
        data = "".join(f"{digests[path]}  {path}\n" for path in paths).encode()
        require(hashlib.sha256(data).hexdigest() == expected,
                f"Unexpected {module} contents. Run tools/install-workbench in a clean checkout.")


def build(root, target, slicers, step):
    files = set(payload(root))
    for name in files:
        copy_file(root / name, target / name)
    prepare_guides(target, files)
    (target / WRITER).write_bytes(FORMAT)
    compiler = Path(shutil.which("blood")).resolve().parent
    for name in ("LICENSE", "THIRD-PARTY-NOTICES.md", "UNICODE-LICENSE.txt"):
        copy_file(compiler / name, target / "notices/blood" / name)
    if slicers:
        (target / ".local/slicers").symlink_to(slicers)
    if step:
        (target / ".local/step.json").write_text(json.dumps(str(step)) + "\n")
    (target / "build").mkdir()
    status = subprocess.run(["blood", "build", "-o", target / "build/kessho"], cwd=root / "engine")
    require(status.returncode == 0, "Blood build failed. Check Clang, the C linker and development headers.")
    rows = inventory(target)
    verify_vendor({key: row[1] for key, row in rows.items() if row[0] != "dir"})
    data = encode(rows)
    (target / MANIFEST).write_bytes(data)
    return release_name(data)


def activate(prefix, candidate, rows, current, releases):
    # Hold the exclusive prefix lock throughout. Until the one commit point,
    # every change below is reversible without touching the active release.
    version = candidate.name
    require(compatible(rows), "Unknown desktop writer format.")
    if version == current:
        print("Already active ·", current)
        return
    old = next(iter(releases.keys() - {current, version}), None)
    retire = None
    added = []
    try:
        if old:
            # Keep this outside automatic staging cleanup. Never recursively
            # remove anything that was once in the user's program directory.
            retire = Path(tempfile.mkdtemp(dir=prefix.parent, prefix=".kessho-retired-"))
            (prefix / old).rename(retire / old)
        if version not in releases:
            candidate.rename(prefix / version)
        links = {} if current else LINKS.copy()
        if not current or WRITER not in releases[current]:
            links[WRITER_LINK] = "current/" + WRITER
        for name, link in links.items():
            (prefix / name).symlink_to(link)
            added.append(name)
        switch(prefix, version, candidate.parent)
    except BaseException:
        active = prefix / "current"
        if active.is_symlink() and os.readlink(active) == version:
            raise  # Interrupted after the atomic switch. Never delete the live tree.
        for name in added:
            (prefix / name).unlink()
        if version not in releases and not candidate.exists():
            discard(prefix / version, rows)
        if retire:
            if (retire / old).exists():
                (retire / old).rename(prefix / old)
            retire.rmdir()
        raise
    if retire:
        try:
            discard(retire / old, releases[old])
            retire.rmdir()
        except OSError:
            print("Warning · New release active. Inspect the previous inactive files at", retire)
    print("Active ·", version)
    print("Launch ·", prefix / "kessho")
    print("Reader ·", prefix / "kessho-reader")


def install(root, prefix, slicers, step, upgrade, probe):
    destination(prefix)
    for folder in (slicers, step):
        if folder:
            require(folder.is_absolute() and folder == folder.resolve() and not folder.is_relative_to(prefix),
                    "Use absolute paths to external installations without symbolic links.")
    with ExitStack() as stack:
        if upgrade:
            stack.enter_context(lock(prefix))
            current, releases = layout(prefix)
            if WRITER not in releases[current]:
                print("Warning · Upgrading a prototype. Rollback to its older writer will be disabled.")
            else:
                require(compatible(releases[current]), "Incompatible desktop writer. Use a new program directory.")
        else:
            require(not prefix.exists(), "Destination exists. Use upgrade for a managed installation.")
            current, releases = None, {}
        temp = stack.enter_context(tempfile.TemporaryDirectory(dir=prefix.parent, prefix=".kessho-stage-"))
        stage = Path(temp)
        candidate = stage / "candidate"
        candidate.mkdir()
        version = build(root, candidate, slicers, step)
        probe(candidate)
        candidate = candidate.rename(stage / version)
        rows = verify_release(candidate)
        if upgrade:
            # Another program or manual edit need not honor our advisory lock.
            require(layout(prefix) == (current, releases), "Program changed while building. Inspect it before retrying.")
        else:
            prefix.mkdir()
        try:
            if not upgrade:
                stack.enter_context(lock(prefix))
            activate(prefix, candidate, rows, current, releases)
        except BaseException:
            if not upgrade and not any(prefix.iterdir()):
                prefix.rmdir()
            raise
