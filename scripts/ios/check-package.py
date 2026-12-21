"""Read-only HolySic IPA/TIPA inventory. No extraction, re-signing or network.
Usage: python3 scripts/ios/check-package.py NEW.tipa [OLD.tipa]
The report checks structure, not signatures, entitlements or execution on a device.
"""
import argparse
import json
import plistlib
import re
import zipfile
from pathlib import Path


def inspect(path):
    with zipfile.ZipFile(path) as z:
        files = [item for item in z.infolist() if not item.is_dir()]
        if sum(item.file_size for item in files) > 2_000_000_000:
            raise ValueError('Archive too large for this check')
        entries = {item.filename: item for item in files}
        if len(entries) != len(files):
            raise ValueError('Duplicate archive entries')
        if z.testzip() is not None:
            raise ValueError('Damaged ZIP entry')
        roots = [name[:-10] for name in entries if re.fullmatch(r'Payload/[^/]+[.]app/Info[.]plist', name)]
        if len(roots) != 1:
            raise ValueError('Expected exactly one app')
        root = roots[0]
        index = {name[len(root):]: item for name, item in entries.items() if name.startswith(root)}
        issues = []

        def need(name):
            if name not in index or index[name].file_size == 0:
                issues.append('Missing or empty '+name)
                return False
            return True

        def info(prefix):
            name = prefix+'Info.plist'
            if not need(name):
                return {}
            if index[name].file_size > 2_000_000:
                raise ValueError('Invalid plist size')
            data = plistlib.loads(z.read(index[name]))
            exe = data.get('CFBundleExecutable')
            if isinstance(exe, str) and exe and '/' not in exe:
                need(prefix+exe)
            else:
                issues.append('No executable declared for '+prefix)
            return data

        app = info('')
        need('main.jsbundle')
        need('Assets.car')
        widget = info('PlugIns/HolySicWidget.appex/')
        if widget:
            if widget.get('NSExtension', {}).get('NSExtensionPointIdentifier') != 'com.apple.widgetkit-extension':
                issues.append('Wrong WidgetKit extension point')
            if not str(widget.get('CFBundleIdentifier','')).startswith(str(app.get('CFBundleIdentifier'))+'.'):
                issues.append('Widget bundle ID mismatch')
            for key in ['CFBundleVersion','CFBundleShortVersionString']:
                if not app.get(key) or widget.get(key) != app.get(key):
                    issues.append('Widget mismatch '+key)
        groups = {}
        for name, item in index.items():
            label = name.split('/')[0] if '/' in name or name in ('Assets.car','main.jsbundle',app.get('CFBundleExecutable')) else 'other'
            row = groups.setdefault(label, dict(files=0, compressed=0, raw=0))
            row['files'] += 1
            row['compressed'] += item.compress_size
            row['raw'] += item.file_size
        return dict(archive_bytes=path.stat().st_size, bundle=app.get('CFBundleIdentifier'),
                    version=app.get('CFBundleShortVersionString'), build=app.get('CFBundleVersion'),
                    widget=widget.get('CFBundleIdentifier'), minimum_widget_os=widget.get('MinimumOSVersion'),
                    frameworks=sorted({name.split('/')[1] for name in index if name.startswith('Frameworks/')}),
                    groups=groups, issues=issues)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('new',type=Path)
    parser.add_argument('old',type=Path,nargs='?')
    args=parser.parse_args()
    current=inspect(args.new)
    report={'new':current}
    if args.old:
        old=inspect(args.old)
        report['old']=old
        report['frameworks_no_longer_listed']=sorted(set(old['frameworks'])-set(current['frameworks']))
        report['compressed_delta_bytes']={name:current['groups'].get(name,{}).get('compressed',0)-
            old['groups'].get(name,{}).get('compressed',0) for name in sorted(set(old['groups'])|set(current['groups']))}
    print(json.dumps(report,indent=2,ensure_ascii=False))
    raise SystemExit(1 if current['issues'] else 0)
