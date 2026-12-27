"""Isolated, non-interactive design reader. Never pass a user path to a library."""
from array import array
import json
import math
import os
import sys
import unicodedata

MIB = 1024 ** 2
TRIANGLES = (8 * MIB - 84) // 50


class Unsupported(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Unsupported(message)


def label(text):
    # Treat display names as untrusted even inside an otherwise valid design.
    return ''.join(c for c in text[:96] if not unicodedata.category(c).startswith('C')).strip()


class Scene:
    def __init__(self):
        self.xyz = array('f')
        self.rgb = bytearray()
        self.info = dict(parts=[], warnings=[], triangleLimit=TRIANGLES, triangles=0,
                         colouredCorners=0, unit='mm')
        self.visits = 0

    def warn(self, message):
        if message not in self.info['warnings']:
            self.info['warnings'].append(message)

    def visit(self, depth):
        self.visits += 1
        require(depth <= 32 and self.visits <= 4096, 'Assembly expansion limit reached.')

    def start(self, source, name):
        require(len(self.info['parts']) < 256, 'Too many model instances (maximum 256).')
        self.part = dict(source=source, name=label(name), triangles=0, colours=[],
                         minMm=[math.inf] * 3, maxMm=[-math.inf] * 3)
        self.info['parts'].append(self.part)

    def face(self, points, colours):
        require(self.info['triangles'] < TRIANGLES, 'Model exceeds the 8 MiB triangle budget.')
        self.info['triangles'] += 1
        self.part['triangles'] += 1
        for point, rgb in zip(points, colours, strict=True):
            for i, v in enumerate(point):
                require(abs(v) <= 1e7, 'Invalid model coordinate.')
                self.part['minMm'][i] = min(self.part['minMm'][i], v)
                self.part['maxMm'][i] = max(self.part['maxMm'][i], v)
            self.xyz.extend(point)
            # The fourth byte records presence, including for completely black paint.
            self.rgb.extend(rgb + b'\x01' if rgb else b'\0\0\0\0')
            if rgb:
                self.info['colouredCorners'] += 1
                colour = '#' + rgb.hex().upper()
                palette = self.part['colours']
                if colour not in palette:
                    if len(palette) < 16:
                        palette.append(colour)
                    else:
                        self.part['moreColours'] = True

    def finish(self, dest):
        parts = self.info['parts']
        require(parts and all(p['triangles'] for p in parts), 'Missing printable geometry.')
        for key, op in [('minMm', min), ('maxMm', max)]:
            self.info[key] = [op(p[key][i] for p in parts) for i in range(3)]
        self.warn('The posed STL and standard slice carry one flattened mesh. They omit part structure, paint, material assignments and source settings.')
        meta = json.dumps(self.info, allow_nan=False, separators=(',', ':')).encode()
        require(len(meta) <= MIB // 2, 'Model metadata budget exceeded.')
        if sys.byteorder != 'little':
            self.xyz.byteswap()
        dest.write(meta + b'\n')
        dest.write(self.xyz)
        if self.info['colouredCorners']:
            dest.write(self.rgb)


def run():
    # Some native readers print file content and diagnostics to the process streams.
    # Keep the protocol separate and never echo these strings to the host.
    dest = os.fdopen(os.dup(1), 'wb')
    with open(os.devnull, 'wb') as null:
        os.dup2(null.fileno(), 1)
        os.dup2(null.fileno(), 2)
    sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
    try:
        scene = Scene()
        data = sys.stdin.buffer.read(16 * MIB + 1)
        require(0 < len(data) <= 16 * MIB, 'Choose a design up to 16 MiB.')
        if sys.argv[1] == '3mf':
            from three_mf import read
        elif sys.argv[1] == 'step':
            from step_model import read
        else:
            raise Unsupported('Unsupported design format.')
        read(scene, data)
        scene.finish(dest)
    except Unsupported as error:
        dest.write(json.dumps(dict(error=str(error))).encode() + b'\n')
    except Exception:
        dest.write(b'{"error":"Damaged or unsupported design. Check units, structure and geometry."}\n')
    finally:
        dest.close()


if __name__ == '__main__':
    sys.modules['read_model'] = sys.modules[__name__]
    run()
