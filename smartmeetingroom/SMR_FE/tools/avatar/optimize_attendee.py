"""Tối ưu avatar người dự họp bằng Blender (chạy ngầm, không mở cửa sổ):

    blender -b --factory-startup --python tools/avatar/optimize_attendee.py -- attendee_raw.glb public/models/attendee.glb

Đầu vào: GLB thô xuất từ chính bản dựng bằng code (tools/avatar/export-attendee.html) — giữ nguyên dáng,
tỉ lệ và khung xương của avatar cũ. Các bước:
  1. Gộp các khối cùng VAI TRÒ vật liệu (skin, shirt, jacket…) nằm trên cùng một khớp xương thành 1 khối
     → mỗi người từ ~55 lần vẽ còn ~30.
  2. Hàn đỉnh trùng (đường nối của khối tròn xoay) rồi giảm lưới (Decimate) theo độ lớn từng khối.
  3. Bỏ ảnh texture, thay vật liệu bằng màu trơn để xem thử trong Blender/viewer — lúc chạy, web tự gắn
     lại vật liệu thật theo tên khối (vest theo màu từng người, cà vạt có hoạ tiết, huy hiệu trường…).
  4. Xuất GLB không nén Draco (khỏi phải tải bộ giải nén), Y hướng lên như Three.js.
Tên khớp xương (Body, Head, Thigh_R, Shin_R, Upper_R, Fore_R…) giữ nguyên để web điều khiển dáng ngồi/đứng/đi.
"""

import os
import sys

import bmesh
import bpy

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if len(argv) < 2:
    raise SystemExit("Cần 2 tham số: <glb thô> <glb ra>")
SRC, DST = os.path.abspath(argv[0]), os.path.abspath(argv[1])

# Màu xem thử (web không dùng — web gắn vật liệu theo tên khối)
PREVIEW = {
    "skin": (0.88, 0.86, 0.82),
    "hair": (0.03, 0.025, 0.02),
    "shirt": (0.85, 0.85, 0.82),
    "collar": (0.95, 0.95, 0.94),
    "pants": (0.03, 0.04, 0.08),
    "jacket": (0.03, 0.04, 0.08),
    "shoe": (0.01, 0.01, 0.012),
    "sock": (0.012, 0.013, 0.018),
    "tie": (0.25, 0.02, 0.03),
    "tieKnot": (0.25, 0.02, 0.03),
    "button": (0.01, 0.01, 0.01),
    "gold": (0.6, 0.45, 0.15),
    "badge": (0.02, 0.1, 0.25),
    "eye": (0.02, 0.02, 0.025),
}
# Khối có texture (cà vạt, huy hiệu) giữ nguyên lưới để toạ độ texture không méo
KEEP_DETAIL = {"tie", "tieKnot", "badge", "gold", "button", "eye"}


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def role_of(name):
    return name.split(".")[0]


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
before_objs, before_tris = len(meshes), sum(tri_count(o) for o in meshes)
# glTF dùng chung 1 lưới cho các khối giống nhau (2 giày, 2 bàn tay…) → tách riêng mới gộp/giảm lưới được
for o in meshes:
    if o.data.users > 1:
        o.data = o.data.copy()

# 1) gộp theo (khớp cha, vai trò)
groups = {}
for o in meshes:
    groups.setdefault((o.parent.name if o.parent else "", role_of(o.name)), []).append(o)
joined = []
for (parent, role), objs in groups.items():
    target = objs[0]
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=target, object=target, selected_objects=objs, selected_editable_objects=objs):
            bpy.ops.object.join()
    target.name = role
    target.data.name = role
    joined.append(target)

# 2) dọn lưới + giảm lưới
for o in joined:
    me = o.data
    if me.has_custom_normals:
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    role = role_of(o.name)
    t = tri_count(o)
    if role in KEEP_DETAIL or t <= 120:
        continue
    ratio = 0.22 if t > 3000 else 0.3 if t > 1200 else 0.4 if t > 400 else 0.55
    mod = o.modifiers.new("decimate", "DECIMATE")
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier=mod.name)

# 3) vật liệu màu trơn, bỏ ảnh
for o in joined:
    role = role_of(o.name)
    m = bpy.data.materials.get(f"m_{role}") or bpy.data.materials.new(f"m_{role}")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*PREVIEW.get(role, (0.5, 0.5, 0.5)), 1)
        bsdf.inputs["Roughness"].default_value = 0.6
    o.data.materials.clear()
    o.data.materials.append(m)
for img in list(bpy.data.images):
    bpy.data.images.remove(img)

after_tris = sum(tri_count(o) for o in joined)

# 4) xuất GLB (chỉ truyền tham số mà phiên bản Blender này có)
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
want = dict(
    filepath=DST,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_animations=False,
    export_skins=False,
    export_morph=False,
    export_draco_mesh_compression_enable=False,
    export_extras=False,
    export_cameras=False,
    export_lights=False,
)
os.makedirs(os.path.dirname(DST), exist_ok=True)
bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})

print(
    f"[avatar] khối: {before_objs} → {len(joined)} | tam giác: {before_tris} → {after_tris} "
    f"| {os.path.getsize(SRC) // 1024} KB → {os.path.getsize(DST) // 1024} KB | ra: {DST}"
)
