from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
import math
def sample(path):
    W,H=landscape(A4)
    c=canvas.Canvas(path,pagesize=(W,H))
    c.setTitle("PDF2DXF sample - mould plate")
    c.setLineWidth(0.7)
    c.rect(10*mm,10*mm,W-20*mm,H-20*mm)  # border
    # title block
    tx=W-10*mm-120*mm; ty=10*mm
    c.rect(tx,ty,120*mm,30*mm)
    c.line(tx,ty+15*mm,tx+120*mm,ty+15*mm); c.line(tx+60*mm,ty,tx+60*mm,ty+30*mm)
    c.setFont("Helvetica-Bold",10); c.drawString(tx+3*mm,ty+20*mm,"MOULD PLATE A-01")
    c.setFont("Helvetica",7); c.drawString(tx+3*mm,ty+5*mm,"SCALE 1:1   UNIT mm")
    c.drawString(tx+63*mm,ty+20*mm,"MATERIAL: P20 steel"); c.drawString(tx+63*mm,ty+5*mm,"DRAWN: PDF2DXF demo")
    # plate 150x100 at (40,60)
    ox,oy=40*mm,60*mm
    c.setLineWidth(1)
    c.roundRect(ox,oy,150*mm,100*mm,6*mm)
    # 4 guide pin holes
    for dx,dy in [(15,15),(135,15),(15,85),(135,85)]:
        c.circle(ox+dx*mm,oy+dy*mm,6*mm)
    # cavity
    c.setStrokeColorRGB(1,0,0)
    c.rect(ox+45*mm,oy+30*mm,60*mm,40*mm)
    c.circle(ox+75*mm,oy+50*mm,12*mm)
    # centre lines
    c.setStrokeColorRGB(0,0,1); c.setLineWidth(0.3); c.setDash(6,2)
    c.line(ox-5*mm,oy+50*mm,ox+155*mm,oy+50*mm); c.line(ox+75*mm,oy-5*mm,ox+75*mm,oy+105*mm)
    c.setDash()
    # dimensions
    c.setStrokeColorRGB(0,0.6,0); c.setFillColorRGB(0,0.6,0)
    c.line(ox,oy-10*mm,ox+150*mm,oy-10*mm)
    c.setFont("Helvetica",8); c.drawCentredString(ox+75*mm,oy-8*mm,"150")
    c.line(ox-10*mm,oy,ox-10*mm,oy+100*mm)
    c.saveState(); c.translate(ox-12*mm,oy+50*mm); c.rotate(90); c.drawCentredString(0,0,"100"); c.restoreState()
    c.setFillColorRGB(0,0,0); c.setStrokeColorRGB(0,0,0)
    # rotated/transformed detail: hex insert rotated 30deg, scaled
    c.saveState(); c.translate(240*mm,120*mm); c.rotate(30); c.scale(1.5,1.5)
    p=c.beginPath()
    for i in range(6):
        a=math.radians(60*i); x,y=15*mm*math.cos(a),15*mm*math.sin(a)
        (p.moveTo if i==0 else p.lineTo)(x,y)
    p.close(); c.drawPath(p,stroke=1,fill=0)
    c.circle(0,0,5*mm)
    c.setFont("Helvetica",6); c.drawCentredString(0,-22*mm,"DETAIL B (2:1 ROT 30)")
    c.restoreState()
    c.setFont("Helvetica",7); c.drawString(15*mm,H-16*mm,"Sample drawing for PDF2DXF - lines, arcs, text, rotated group")
    c.showPage()
    # page 2: simple floor plan
    c.setLineWidth(2); c.rect(30*mm,30*mm,200*mm,130*mm); c.line(130*mm,30*mm,130*mm,160*mm)
    c.setFont("Helvetica",12); c.drawString(60*mm,100*mm,"LIVING 5.0 x 6.5 m"); c.drawString(160*mm,100*mm,"BEDROOM")
    c.arc(130*mm-20*mm,80*mm-20*mm,130*mm+20*mm,80*mm+20*mm,0,90)
    c.showPage(); c.save()
sample("sample.pdf")
