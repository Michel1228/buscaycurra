"""
Avatar de Guzzi a partir de GUZZI_avatar.blend, con el acabado del vídeo de
referencia (22762.mp4): piel de lima aterciopelada, sombrero de fieltro, traje
de tweed, ojos con brillo. Saca un PNG transparente por variante:

  boca: cerrada | a1 | a2 | a3   (de menos a más abierta)
  ojos: abiertos | cerrados

Uso:
  blender -b GUZZI_avatar.blend --python-exit-code 1 -P guzzi_avatar.py -- \
      --out DIR --res 640 --samples 96 --variantes cerrada-abiertos,a2-abiertos
"""
import bpy, bmesh, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(nombre, defecto):
    if nombre in argv:
        return argv[argv.index(nombre) + 1]
    return defecto

OUT = arg("--out", "C:/tmp/guzzi")
RES = int(arg("--res", "512"))
SAMPLES = int(arg("--samples", "48"))
VARIANTES = arg("--variantes", "cerrada-abiertos").split(",")
YAW = float(arg("--yaw", "14"))       # grados: cámara un poco a la derecha, como en el vídeo
os.makedirs(OUT, exist_ok=True)

scene = bpy.context.scene
O = bpy.data.objects

# ── Fuera el maletín ─────────────────────────────────────────────────────────
for o in O:
    p = o
    while p is not None:
        if p.name == "Maletín de GUZZI":
            o.hide_render = True
            break
        p = p.parent

# ── Materiales con el acabado del vídeo ──────────────────────────────────────
def bsdf_de(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")

def poner(b, nombre, valor):
    if nombre in b.inputs:
        b.inputs[nombre].default_value = valor

def coord_objeto(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    return tc.outputs["Object"]

def bump_ruido(nt, b, escala, fuerza, distancia, detalle=8.0):
    co = coord_objeto(nt)
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = escala
    nz.inputs["Detail"].default_value = detalle
    nz.inputs["Roughness"].default_value = 0.65
    nt.links.new(co, nz.inputs["Vector"])
    bu = nt.nodes.new("ShaderNodeBump")
    bu.inputs["Strength"].default_value = fuerza
    bu.inputs["Distance"].default_value = distancia
    nt.links.new(nz.outputs["Fac"], bu.inputs["Height"])
    nt.links.new(bu.outputs["Normal"], b.inputs["Normal"])
    return nz

def variar_color(nt, b, escala, oscuro, claro):
    """Mancha suave de color (claro/oscuro) multiplicada sobre el color que ya hay."""
    sock = b.inputs["Base Color"]
    origen = sock.links[0].from_socket if sock.is_linked else None
    base = tuple(sock.default_value)
    co = coord_objeto(nt)
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = escala
    nz.inputs["Detail"].default_value = 3.0
    nt.links.new(co, nz.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (oscuro, oscuro, oscuro, 1)
    ramp.color_ramp.elements[1].position = 0.7
    ramp.color_ramp.elements[1].color = (claro, claro, claro, 1)
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    if origen is not None:
        nt.links.new(origen, mix.inputs["A"])
    else:
        mix.inputs["A"].default_value = base
    nt.links.new(ramp.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], sock)

def piel(nombre):
    m = bpy.data.materials[nombre]
    nt = m.node_tree
    b = bsdf_de(m)
    # Lima del vídeo: algo más clara y amarilla que el modelo.
    if not b.inputs["Base Color"].is_linked:
        b.inputs["Base Color"].default_value = (0.36, 0.56, 0.05, 1)
    variar_color(nt, b, 5.0, 0.88, 1.1)
    bump_ruido(nt, b, 260.0, 0.22, 0.004)
    poner(b, "Roughness", 0.58)
    poner(b, "Subsurface Weight", 0.18)
    poner(b, "Subsurface Radius", (0.35, 0.6, 0.15))
    poner(b, "Subsurface Scale", 0.04)
    poner(b, "Sheen Weight", 0.18)
    poner(b, "Sheen Roughness", 0.4)
    poner(b, "Sheen Tint", (0.7, 1.0, 0.35, 1))

def fieltro(nombre, claro=1.0):
    m = bpy.data.materials[nombre]
    nt = m.node_tree
    b = bsdf_de(m)
    c = b.inputs["Base Color"].default_value
    b.inputs["Base Color"].default_value = (c[0] * claro, c[1] * claro, c[2] * claro, 1)
    variar_color(nt, b, 40.0, 0.85, 1.15)
    bump_ruido(nt, b, 600.0, 0.35, 0.003)
    poner(b, "Roughness", 0.9)
    poner(b, "Sheen Weight", 0.8)
    poner(b, "Sheen Roughness", 0.5)
    poner(b, "Sheen Tint", (0.8, 0.8, 0.8, 1))

def tweed(nombre, claro=1.0):
    m = bpy.data.materials[nombre]
    nt = m.node_tree
    b = bsdf_de(m)
    c = b.inputs["Base Color"].default_value
    b.inputs["Base Color"].default_value = (c[0] * claro, c[1] * claro, c[2] * claro, 1)
    # Motas de lana clara sobre el gris carbón.
    variar_color(nt, b, 900.0, 0.7, 1.6)
    bump_ruido(nt, b, 1400.0, 0.45, 0.002, detalle=4.0)
    poner(b, "Roughness", 0.92)
    poner(b, "Sheen Weight", 0.6)
    poner(b, "Sheen Roughness", 0.5)

piel("Piel verde con rubor")
piel("Verde oliva GUZZI")
fieltro("Fieltro gris", claro=1.55)
tweed("Traje gris carbón", claro=0.68)
tweed("Solapas del traje", claro=0.6)
ojos = bsdf_de(bpy.data.materials["Ojos grafito"])
poner(ojos, "Coat Weight", 1.0)
poner(ojos, "Coat Roughness", 0.03)
poner(ojos, "Roughness", 0.12)
camisa = bpy.data.materials["Camisa marfil"]
bump_ruido(camisa.node_tree, bsdf_de(camisa), 900.0, 0.12, 0.001)
cuero = bsdf_de(bpy.data.materials["Almohadillas negras"])
poner(cuero, "Roughness", 0.5)
poner(cuero, "Coat Weight", 0.25)


# ── Mejillas más sonrosadas (como en el vídeo) ───────────────────────────────
def avivar_rubor():
    me = O["Cabeza verde"].data
    at = me.color_attributes["Color"]
    ratios = []
    for d in at.data:
        r, g, b, a = d.color
        ratios.append(r / max(g, 1e-4))
    base = sorted(ratios)[len(ratios) // 2]
    top = max(ratios)
    print("[rubor] base", round(base, 3), "max", round(top, 3))
    rosa = (1.0, 0.3, 0.27)
    for d, q in zip(at.data, ratios):
        f = max(0.0, min(1.0, (q - base) / max(top - base, 1e-4)))
        f = min(1.0, f ** 0.7 * 1.05)
        r, g, b, a = d.color
        d.color = (r + (rosa[0] - r) * f, g + (rosa[1] - g) * f, b + (rosa[2] - b) * f, a)
    # Un poco más amarilla y menos azul, como la lima del vídeo.
    for d in at.data:
        r, g, b, a = d.color
        d.color = (r * 1.32, g * 1.16, b * 0.28, a)
avivar_rubor()

# ── Copa de fedora nueva: hundida por el centro y pellizcada delante ───────
def fedora():
    vieja = O["Copa del sombrero"]
    pts = [vieja.matrix_world @ v.co for v in vieja.data.vertices]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2
    rx0 = (max(p.x for p in pts) - min(p.x for p in pts)) / 2
    ry0 = (max(p.y for p in pts) - min(p.y for p in pts)) / 2
    z0 = min(p.z for p in pts) + 0.01
    ztop = max(p.z for p in pts) - 0.01
    N = 72
    anillos = []
    for i in range(13):                       # paredes
        t = i / 12
        z = z0 + t * (ztop - z0)
        fila = []
        for k in range(N):
            th = 2 * math.pi * k / N
            r = 1 - 0.1 * t ** 1.4
            for thp in (-math.pi / 2 - 0.75, -math.pi / 2 + 0.75):   # pellizcos delanteros (y<0)
                d = math.atan2(math.sin(th - thp), math.cos(th - thp))
                r *= 1 - 0.09 * t ** 2 * math.exp(-(d / 0.38) ** 2)
            fila.append(Vector((cx + rx0 * r * math.cos(th), cy + ry0 * r * math.sin(th), z)))
        anillos.append(fila)
    tope = anillos[-1]
    for j in range(1, 10):                    # tapa, del borde al centro
        sfac = 1 - j / 10
        fila = []
        for k in range(N):
            b = tope[k]
            x = cx + (b.x - cx) * sfac
            y = cy + (b.y - cy) * sfac
            hund = 0.085 * math.exp(-((x - cx) / 0.17) ** 2) * (1 - sfac ** 4)
            z = ztop + 0.025 * (1 - sfac ** 2) - hund
            fila.append(Vector((x, y, z)))
        anillos.append(fila)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in fila] for fila in anillos]
    for a in range(len(vs) - 1):
        for k in range(N):
            bm.faces.new((vs[a][k], vs[a][(k + 1) % N], vs[a + 1][(k + 1) % N], vs[a + 1][k]))
    c = bm.verts.new(Vector((cx, cy, ztop + 0.025 - 0.085)))
    for k in range(N):
        bm.faces.new((vs[-1][k], vs[-1][(k + 1) % N], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Copa fedora")
    bm.to_mesh(me)
    bm.free()
    for pl in me.polygons:
        pl.use_smooth = True
    me.materials.append(bpy.data.materials["Fieltro gris"])
    ob = bpy.data.objects.new("Copa fedora", me)
    scene.collection.objects.link(ob)
    ob.modifiers.new("Suave", "SUBSURF").render_levels = 2
    vieja.hide_render = True
    cinta = O["Cinta negra del sombrero"]
    from mathutils import Matrix
    cz = 2.62
    cinta.matrix_world = Matrix.Translation((0, 0, cz)) @ Matrix.Diagonal((1.025, 1.03, 1.7, 1)) @ Matrix.Translation((0, 0, -cz)) @ cinta.matrix_world
    # Sombrero un poco ladeado, como en la referencia
    piv = Matrix.Translation((0, 0, 2.55))
    giro = piv @ Matrix.Rotation(math.radians(float(arg("--ladeo", "6"))), 4, "Y") @ piv.inverted()
    for n in ("Ala redondeada", "Copa fedora", "Cinta negra del sombrero"):
        O[n].matrix_world = giro @ O[n].matrix_world
fedora()
banda = bpy.data.materials["Cinta y corbata negra"].copy()
banda.name = "Banda satinada"
bb = bsdf_de(banda)
poner(bb, "Roughness", 0.32)
poner(bb, "Coat Weight", 0.4)
O["Cinta negra del sombrero"].data.materials[0] = banda
fm = bsdf_de(bpy.data.materials["Fieltro gris"])
c = fm.inputs["Base Color"].default_value
fm.inputs["Base Color"].default_value = (c[0] * 1.06, c[1] * 1.0, c[2] * 0.94, 1)

# ── Boca abierta: agujero con forma de D sonriente, por booleana ─────────────
cabeza = O["Cabeza verde"]
sonrisa = O["Sonrisa"]

def caja_mundo(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx

smn, smx = caja_mundo(sonrisa)
ancho_sonrisa = smx.x - smn.x
z_arriba = smx.z - 0.01            # el borde de arriba de la boca, a la altura de la sonrisa
y_frente = smn.y + 0.01            # superficie de la cara

interior = bpy.data.materials.new("Boca interior")
bi = bsdf_de(interior)
bi.inputs["Base Color"].default_value = (0.09, 0.012, 0.012, 1)
poner(bi, "Roughness", 0.55)
lengua_mat = bpy.data.materials.new("Lengua")
bl = bsdf_de(lengua_mat)
bl.inputs["Base Color"].default_value = (0.62, 0.13, 0.13, 1)
poner(bl, "Roughness", 0.45)
poner(bl, "Subsurface Weight", 0.2)

def objeto_esfera(nombre, mat, transformar):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=1.0)
    for v in bm.verts:
        v.co = transformar(v.co.copy())
    me = bpy.data.meshes.new(nombre)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    ob = bpy.data.objects.new(nombre, me)
    scene.collection.objects.link(ob)
    return ob

boca_objs = []
def abrir_boca(alto):
    ancho = ancho_sonrisa * 0.92
    def corte(co):
        x, y, z = co
        if z > 0:
            z *= 0.3                       # arriba casi plano: forma de D
        z = (z - 0.3) / 1.3 * alto         # de 0 (arriba) a -alto (abajo)
        z += (x * x) * alto * 0.35 + (x * x) * 0.02   # esquinas hacia arriba: sonríe
        y = y * 0.09 - (x * x) * 0.0       # profundidad
        return Vector((x * ancho / 2, y_frente + y, z_arriba + z))
    cutter = objeto_esfera("Corte boca", interior, corte)
    cutter.hide_render = True
    cutter.display_type = "WIRE"
    mod = cabeza.modifiers.new("Boca", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    try:
        mod.solver = "EXACT"
    except TypeError:
        pass
    mod.object = cutter
    if hasattr(mod, "material_mode"):
        mod.material_mode = "TRANSFER"
    def lengua(co):
        x, y, z = co
        return Vector((x * ancho * 0.30, y_frente + 0.05 + y * 0.05, z_arriba - alto * 0.86 + z * alto * 0.32))
    lg = objeto_esfera("Lengua", lengua_mat, lengua)
    sonrisa.hide_render = True
    boca_objs.extend([cutter, lg])
    return mod

def cerrar_boca():
    for m in list(cabeza.modifiers):
        if m.name == "Boca":
            cabeza.modifiers.remove(m)
    for o in boca_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    boca_objs.clear()
    sonrisa.hide_render = False

ALTOS = {"a1": 0.045, "a2": 0.085, "a3": 0.13}

# ── Parpadeo: el ojo se aplasta hacia abajo y se apagan los brillos ──────────
ojos_objs = [O["Ojo derecho"], O["Ojo izquierdo"], O["Contorno derecho"], O["Contorno izquierdo"]]
brillos = [o for o in O if o.name.startswith("Brillo")]
guardado = {o.name: (o.scale.copy(), o.location.copy()) for o in ojos_objs}
def ojos_cerrados(si):
    for o in ojos_objs:
        s, l = guardado[o.name]
        if si:
            o.scale = (s.x, s.y, s.z * 0.13)
            o.location = (l.x, l.y, l.z - o.dimensions.z * 0.25)
        else:
            o.scale = s
            o.location = l
    for b in brillos:
        b.hide_render = si

# ── Cámara: busto, un poco de lado como en el vídeo ──────────────────────────
cam = scene.camera
centro = Vector((0.0, 0.0, float(arg("--cz", "2.1"))))
dist = 9.0
yaw = math.radians(YAW)
cam.location = (math.sin(yaw) * dist, -math.cos(yaw) * dist, centro.z + float(arg("--alturacam", "0.9")))
direccion = centro - cam.location
cam.rotation_euler = direccion.to_track_quat("-Z", "Y").to_euler()
cam.data.type = "PERSP"
cam.data.lens = 85
cam.data.sensor_fit = "VERTICAL"
cam.data.sensor_height = 24 * 2.75 / 2.75  # se ajusta con el encuadre de abajo
# Encuadre: de los hombros (z≈0.8) a la punta de las antenas (z≈3.3), con aire.
alto_visible = float(arg("--alto", "2.6"))
cam.data.sensor_height = alto_visible / dist * cam.data.lens

# ── Render ───────────────────────────────────────────────────────────────────
scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.seed = 7
scene.render.film_transparent = True
scene.render.resolution_x = RES
scene.render.resolution_y = RES
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("HIP", "CUDA", "OPTIX"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                scene.cycles.device = "GPU"
                print("[render] GPU", backend, [d.name for d in gpus])
                break
        except TypeError:
            continue
except Exception as e:
    print("[render] sin GPU:", e)

for v in VARIANTES:
    boca, ojo = v.split("-")
    cerrar_boca()
    if boca in ALTOS:
        abrir_boca(ALTOS[boca])
    ojos_cerrados(ojo == "cerrados")
    scene.render.filepath = os.path.join(OUT, f"{v}.png")
    bpy.ops.render.render(write_still=True)
    print("[render] hecho", scene.render.filepath)
