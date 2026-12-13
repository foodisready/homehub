# The tai chi figure's body (src/app/features/family/movement-body.ts): packs the Superhero male's body mesh and
# skeleton from Quaternius's Universal Base Characters kit (CC0 1.0, quaternius.com) into a small .glb, with no eyes,
# eyebrows, materials or textures (the figure is drawn with its own sketch shader) and only the attributes it uses.
#
#   python3 scripts/pack-figure-body.py "Godot - UE/Superhero_Male_FullBody.gltf" "Godot - UE/Superhero_Male_FullBody.bin" public/figure/body.glb
#   sips -s format jpeg -s formatOptions 88 -Z 1024 "Godot - UE/T_Superhero_Male_Normal.png" --out public/figure/body-normal.jpg
import json, struct, sys
src_gltf, src_bin, out = sys.argv[1:4]
g = json.load(open(src_gltf)); b = open(src_bin, 'rb').read()
SIZES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def raw(ai):
    a = g['accessors'][ai]; v = g['bufferViews'][a['bufferView']]
    n = a['count'] * COMP[a['type']] * SIZES[a['componentType']]
    stride = v.get('byteStride'); start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    el = COMP[a['type']] * SIZES[a['componentType']]
    if stride and stride != el:
        return b''.join(b[start + i * stride: start + i * stride + el] for i in range(a['count']))
    return b[start:start + n]
body = g['meshes'][2]['primitives'][0]
keep = {k: body['attributes'][k] for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0')}
data = bytearray(); views = []; accs = []
def add(ai, target=None):
    a = dict(g['accessors'][ai]); chunk = raw(ai)
    while len(data) % 4: data.append(0)
    v = {'buffer': 0, 'byteOffset': len(data), 'byteLength': len(chunk)}
    if target: v['target'] = target
    data.extend(chunk); views.append(v)
    a['bufferView'] = len(views) - 1; a.pop('byteOffset', None); a.pop('sparse', None)
    accs.append(a); return len(accs) - 1
attrs = {k: add(v, 34962) for k, v in keep.items()}
idx = add(body['indices'], 34963)
ibm = add(g['skins'][0]['inverseBindMatrices'])
nodes = g['nodes']
for i, n in enumerate(nodes):
    if n.get('name') in ('Eyes', 'Eyebrows'): n.pop('mesh', None); n.pop('skin', None)
nodes[67]['mesh'] = 0
skin = dict(g['skins'][0]); skin['inverseBindMatrices'] = ibm
outj = {'asset': {'version': '2.0', 'generator': 'HomeHub pack_body.py; model by Quaternius, CC0 1.0'},
        'scene': 0, 'scenes': g['scenes'], 'nodes': nodes,
        'meshes': [{'name': 'Body', 'primitives': [{'attributes': attrs, 'indices': idx, 'mode': body.get('mode', 4)}]}],
        'skins': [skin], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(data)}]}
while len(data) % 4: data.append(0)
outj['buffers'][0]['byteLength'] = len(data)
js = json.dumps(outj, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(data)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(data), 0x004E4942) + bytes(data)
open(out, 'wb').write(glb); print(out, len(glb), 'bytes')
