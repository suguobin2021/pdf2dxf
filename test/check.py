import ezdxf, sys
from ezdxf import recover
for f in sys.argv[1:]:
    doc=ezdxf.readfile(f); a=doc.audit()
    msp=doc.modelspace()
    from collections import Counter
    print(f, doc.dxfversion, Counter(e.dxftype() for e in msp), 'errors',len(a.errors),'fixes',len(a.fixes))
    print(' layers',[l.dxf.name for l in doc.layers])
    for e in msp.query('POLYLINE'):
        v=[x.dxf.location for x in e.vertices]
        xs=[p.x for p in v]; ys=[p.y for p in v]
        print('  poly n=%d closed=%s bbox=(%.1f,%.1f)-(%.1f,%.1f) layer=%s'%(len(v),e.is_closed,min(xs),min(ys),max(xs),max(ys),e.dxf.layer))
