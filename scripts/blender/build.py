# Blender の中で動く入口：node scripts/build-models.mjs から呼ばれる。作るものは BUILDERS に並べる
import sys, os, json, traceback, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))


def log(*a):
    with open(P['log'], 'a', encoding='utf-8') as f:
        f.write(' '.join(str(x) for x in a) + '\n')


try:
    import bpy
    log('Blender', bpy.app.version_string)
    import lib
    lib.log = log
    BUILDERS = {}
    for mod in ('test', 'human', 'frame', 'van', 'sail', 'trees', 'buildings'):
        try:
            m = __import__(mod)
        except ModuleNotFoundError as e:
            if e.name != mod:
                raise
            continue
        BUILDERS.update(m.BUILDERS)
    for name, fn in BUILDERS.items():
        if P['only'] and name not in P['only']:
            continue
        if not P['only'] and name.startswith('test'):
            continue
        t0 = time.time()
        lib.reset()
        fn(P)
        log(f'ok {name} ({time.time() - t0:.1f} 秒)')
    log('DONE')
except Exception:
    log(traceback.format_exc())
    log('ERROR')
