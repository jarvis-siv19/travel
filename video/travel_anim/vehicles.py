"""Vehicle sprites: detailed top-down with semi-3D shading.

Sprites are drawn pointing up (-y) at supersample, then oriented to the
path heading. Banking is faked with a slight shear + vertical squash +
shadow separation, which reads as tilt at reel scale.
"""
import math
from PIL import Image, ImageDraw, ImageFilter

def _sprite_canvas(): return Image.new("RGBA",(560,560),(0,0,0,0))
def _shade(d,box,top,bottom):
    x0,y0,x1,y1=box
    for i in range(int(y1-y0)):
        t=i/max(1,(y1-y0))
        c=tuple(int(top[k]*(1-t)+bottom[k]*t) for k in range(3))+(255,)
        d.line([(x0,y0+i),(x1,y0+i)],fill=c)
def plane_sprite():
    im=_sprite_canvas(); d=ImageDraw.Draw(im); cx=280
    body=(248,250,253,255); shade=(205,218,232,255); accent=(14,116,199,255); dark=(24,38,60,255)
    # horizontal stabilizers
    d.polygon([(cx-16,432),(cx-150,528),(cx-150,554),(cx-18,500)],fill=accent,outline=dark,width=5)
    d.polygon([(cx+16,432),(cx+150,528),(cx+150,554),(cx+18,500)],fill=accent,outline=dark,width=5)
    # vertical tail fin (top-down sliver)
    d.polygon([(cx-9,420),(cx+9,420),(cx+5,532),(cx-5,532)],fill=accent)
    # swept main wings with shading + winglets
    for sgn in (-1,1):
        d.polygon([(cx+sgn*24,238),(cx+sgn*252,402),(cx+sgn*252,442),(cx+sgn*28,352)],fill=body,outline=dark,width=6)
        d.polygon([(cx+sgn*24,300),(cx+sgn*252,442),(cx+sgn*28,352)],fill=shade)
        d.polygon([(cx+sgn*238,392),(cx+sgn*262,352),(cx+sgn*262,442),(cx+sgn*238,442)],fill=accent)
        # flap lines
        d.line([(cx+sgn*60,330),(cx+sgn*240,428)],fill=(150,168,190,255),width=5)
    # engines with intake rings
    for ex in (cx-142,cx+142):
        d.rounded_rectangle([ex-30,308,ex+30,416],radius=30,fill=(225,233,243,255),outline=dark,width=6)
        d.ellipse([ex-30,308,ex+30,356],fill=dark)
        d.ellipse([ex-17,318,ex+17,348],fill=(90,130,170,255))
        d.rectangle([ex-30,392,ex+30,404],fill=accent)
    # fuselage with gradient shading
    fus=Image.new("RGBA",(560,560),(0,0,0,0)); fd=ImageDraw.Draw(fus)
    fd.polygon([(cx,22),(cx+40,140),(cx+45,392),(cx+26,532),(cx-26,532),(cx-45,392),(cx-40,140)],fill=body)
    _shade(fd,(cx-45,22,cx+45,532),(252,253,255),(196,212,228))
    mask=Image.new("L",(560,560),0); md=ImageDraw.Draw(mask)
    md.polygon([(cx,22),(cx+40,140),(cx+45,392),(cx+26,532),(cx-26,532),(cx-45,392),(cx-40,140)],fill=255)
    im.paste(fus,(0,0),mask); d=ImageDraw.Draw(im)
    d.polygon([(cx,22),(cx+40,140),(cx+45,392),(cx+26,532),(cx-26,532),(cx-45,392),(cx-40,140)],outline=dark,width=6)
    # nose + cockpit windows
    d.polygon([(cx,22),(cx+34,116),(cx-34,116)],fill=accent)
    d.rounded_rectangle([cx-26,128,cx+26,176],radius=20,fill=dark)
    d.line([(cx,128),(cx,176)],fill=(140,190,230,255),width=5)
    # passenger window rows
    for y in range(206,470,26):
        for sgn in (-1,1):
            d.ellipse([cx+sgn*30-6,y,cx+sgn*30+6,y+12],fill=(70,110,150,255))
    d.rectangle([cx-45,352,cx+45,368],fill=accent)
    return im
def car_sprite(color):
    im=_sprite_canvas(); d=ImageDraw.Draw(im); cx=280
    dark=(18,24,36,255); glass=(24,44,70,255)
    # wheels with hubs
    for wx,wy in [(176,128),(352,128),(176,392),(352,392)]:
        d.rounded_rectangle([wx,wy,wx+34,wy+84],radius=16,fill=dark)
        d.ellipse([wx+8,wy+28,wx+26,wy+56],fill=(120,130,145,255))
    # body gradient
    bod=Image.new("RGBA",(560,560),(0,0,0,0)); bd=ImageDraw.Draw(bod)
    _shade(bd,(196,58,364,502),tuple(min(255,c+45) for c in color),tuple(max(0,c-55) for c in color))
    mask=Image.new("L",(560,560),0); md=ImageDraw.Draw(mask)
    md.rounded_rectangle([196,58,364,502],radius=72,fill=255)
    im.paste(bod,(0,0),mask); d=ImageDraw.Draw(im)
    d.rounded_rectangle([196,58,364,502],radius=72,outline=dark,width=7)
    # hood + trunk lines, mirrors
    d.arc([214,84,346,190],start=200,end=340,fill=(0,0,0,90),width=5)
    d.line([(216,452),(344,452)],fill=(0,0,0,90),width=5)
    for mx in (178,356):
        d.rounded_rectangle([mx,196,mx+28,228],radius=10,fill=dark)
    # cabin: windshield, roof, rear glass, pillars
    d.rounded_rectangle([218,176,342,392],radius=48,fill=glass,outline=dark,width=5)
    d.polygon([(228,196),(332,196),(342,246),(218,246)],fill=(130,195,235,255))
    d.rounded_rectangle([230,252,330,344],radius=30,fill=tuple(max(0,c-25) for c in color)+(255,))
    d.rectangle([252,252,308,344],fill=(255,255,255,55))  # roof sheen
    d.polygon([(222,352),(338,352),(330,388),(230,388)],fill=(95,150,195,255))
    # headlights / taillights / grille
    for hx in (222,306):
        d.rounded_rectangle([hx,72,hx+34,104],radius=14,fill=(255,246,196,255),outline=dark,width=4)
        d.rounded_rectangle([hx,462,hx+34,490],radius=12,fill=(222,45,45,255),outline=dark,width=4)
    d.rounded_rectangle([258,66,302,92],radius=10,fill=dark)
    return im
def bus_sprite():
    im=_sprite_canvas(); d=ImageDraw.Draw(im)
    dark=(18,24,36,255); glass=(24,44,70,255)
    for wx,wy in [(168,118),(356,118),(168,392),(356,392)]:
        d.rounded_rectangle([wx,wy,wx+36,wy+88],radius=16,fill=dark)
        d.ellipse([wx+9,wy+30,wx+27,wy+58],fill=(120,130,145,255))
    bod=Image.new("RGBA",(560,560),(0,0,0,0)); bd=ImageDraw.Draw(bod)
    _shade(bd,(192,36,368,524),(255,176,92),(214,104,28))
    mask=Image.new("L",(560,560),0); md=ImageDraw.Draw(mask)
    md.rounded_rectangle([192,36,368,524],radius=52,fill=255)
    im.paste(bod,(0,0),mask); d=ImageDraw.Draw(im)
    d.rounded_rectangle([192,36,368,524],radius=52,outline=dark,width=7)
    # windshield + destination board
    d.rounded_rectangle([210,56,350,138],radius=28,fill=(140,205,240,255),outline=dark,width=5)
    d.line([(280,56),(280,138)],fill=dark,width=5)
    d.rounded_rectangle([238,146,322,172],radius=8,fill=dark)
    d.rectangle([248,154,312,164],fill=(250,204,21,255))
    # side window bands with pillars
    for sgn_x in (206,322):
        d.rounded_rectangle([sgn_x,190,sgn_x+32,452],radius=14,fill=glass)
        for y in range(232,452,52):
            d.line([(sgn_x,y),(sgn_x+32,y)],fill=(251,146,60,255),width=7)
    # roof: AC pod + hatches + stripe
    d.rounded_rectangle([252,206,308,420],radius=24,fill=(240,240,244,255),outline=dark,width=5)
    for y in (238,300,362):
        d.line([(260,y),(300,y)],fill=(170,180,195,255),width=6)
    d.rectangle([192,470,368,490],fill=(255,255,255,215))
    for hx in (216,312):
        d.rounded_rectangle([hx,44,hx+32,72],radius=12,fill=(255,246,196,255),outline=dark,width=4)
        d.rounded_rectangle([hx,492,hx+32,518],radius=10,fill=(222,45,45,255),outline=dark,width=4)
    return im
def train_sprite():
    """Unmistakably a train: square-nosed locomotive + 3 passenger cars in
    a line, side window bands, gaps/couplers, pantograph, and a rail track
    (two rails + sleepers) running under it. v6's pointed nose read as a
    ship's bow -- no pointed shapes anywhere here."""
    im=_sprite_canvas(); d=ImageDraw.Draw(im)
    body=(244,114,182,255); deep=(205,70,145,255); dark=(26,26,44,255)
    glass=(24,44,70,255); roof=(232,234,240,255)
    # --- rail track under the train: sleepers + two steel rails ---
    for y in range(6,554,34):
        fade=1.0-abs(y-280)/300.0
        a=int(90+120*max(0.0,fade))
        d.rounded_rectangle([212,y,348,y+13],radius=5,fill=(70,52,40,a))
    for rx in (250,302):
        d.rectangle([rx,0,rx+8,560],fill=(150,158,170,235))
        d.rectangle([rx+2,0,rx+4,560],fill=(225,232,240,235))
    # --- units: locomotive (top) + 3 cars, flat ends, clear gaps ---
    units=[(26,150,True),(168,282,False),(300,414,False),(432,534,False)]
    for top,bottom,is_loco in units:
        # bogies peeking at sides
        for by in (top+14,bottom-42):
            d.rounded_rectangle([220,by,340,by+28],radius=9,fill=dark)
        # car body: square-ended rounded rectangle, pink livery gradient
        bod=Image.new("RGBA",(560,560),(0,0,0,0)); bd=ImageDraw.Draw(bod)
        _shade(bd,(228,top,332,bottom),(255,150,205),(205,70,145))
        mask=Image.new("L",(560,560),0); md=ImageDraw.Draw(mask)
        md.rounded_rectangle([228,top,332,bottom],radius=18,fill=255)
        im.paste(bod,(0,0),mask); d=ImageDraw.Draw(im)
        d.rounded_rectangle([228,top,332,bottom],radius=18,outline=dark,width=7)
        # side window bands (vertical strips) with pillars
        for sx in (238,302):
            d.rounded_rectangle([sx,top+12,sx+20,bottom-12],radius=9,fill=glass)
            y=top+34
            while y<bottom-20:
                d.line([(sx,y),(sx+20,y)],fill=body,width=6); y+=30
        # pale roof strip down the middle
        d.rounded_rectangle([264,top+10,296,bottom-10],radius=14,fill=roof,outline=dark,width=4)
        if is_loco:
            # flat cab front: windshield band + twin headlights, NO point
            d.rounded_rectangle([238,top+12,322,top+52],radius=14,fill=glass,outline=dark,width=5)
            d.line([(280,top+12),(280,top+52)],fill=(140,190,230,255),width=5)
            for hx in (244,298):
                d.ellipse([hx,top+58,hx+18,top+76],fill=(255,246,196,255),outline=dark,width=4)
            d.rectangle([228,top+84,332,top+100],fill=(255,255,255,235))
            # roof fan
            d.rounded_rectangle([262,top+104,298,top+138],radius=10,fill=(90,90,110,255),outline=dark,width=4)
            d.ellipse([270,top+110,290,top+132],outline=(200,205,215,255),width=5)
        else:
            # roof AC boxes
            for ry in (top+26,top+66):
                if ry+24<bottom-12:
                    d.rounded_rectangle([264,ry,296,ry+24],radius=7,fill=(170,180,195,255),outline=dark,width=3)
    # pantograph (diamond) on second car roof
    px,py=280,225
    d.line([(px-26,py+22),(px,py-22),(px+26,py+22)],fill=dark,width=7)
    d.line([(px-26,py-22),(px,py+22),(px+26,py-22)],fill=dark,width=7)
    d.line([(px-34,py-28),(px+34,py-28)],fill=dark,width=8)
    # couplers in the gaps
    for gy in (150,282,414):
        d.rectangle([270,gy,290,gy+18],fill=dark)
    return im
VEHICLES={"flight":plane_sprite(),"car":car_sprite((251,146,60)),"road":car_sprite((251,146,60)),
          "bus":bus_sprite(),"train":train_sprite()}
VEH_SIZE={"flight":158,"car":118,"road":118,"bus":134,"train":162}
_veh_cache={}
def vehicle_img(mode,angle_deg,scale):
    key=(mode,int(round(angle_deg/3)*3),round(scale,2))
    if key not in _veh_cache:
        size=int(VEH_SIZE[mode]*scale)
        sp=VEHICLES[mode].resize((size*2,size*2),Image.LANCZOS)
        sp=sp.rotate(-key[1],resample=Image.BICUBIC,expand=False)
        _veh_cache[key]=sp
    return _veh_cache[key]


VEHICLES={"flight":plane_sprite(),"car":car_sprite((251,146,60)),"road":car_sprite((251,146,60)),
          "bus":bus_sprite(),"train":train_sprite()}
VEH_SIZE={"flight":172,"car":132,"road":132,"bus":148,"train":176}
_cache={}

def _extrude(sp):
    """Semi-3D: stack darkened copies below-left, add top highlight."""
    w,h=sp.size
    canvas=Image.new("RGBA",(w+28,h+28),(0,0,0,0))
    alpha=sp.split()[3]
    for i in range(7,0,-1):
        layer=Image.new("RGBA",(w,h),(16,20,32,0))
        layer.putalpha(alpha.point(lambda a:int(a*0.55)))
        canvas.paste(layer,(14-i,14+i),layer)
    canvas.paste(sp,(14,14),sp)
    hi=Image.new("RGBA",canvas.size,(0,0,0,0))
    hd=ImageDraw.Draw(hi)
    hd.ellipse([w*0.18,10,w*0.82,h*0.55],fill=(255,255,255,42))
    hi=hi.filter(ImageFilter.GaussianBlur(28))
    # clip highlight to sprite silhouette
    sil=Image.new("L",canvas.size,0)
    sil.paste(alpha,(14,14))
    hi.putalpha(Image.composite(hi.split()[3],Image.new("L",canvas.size,0),sil))
    canvas.alpha_composite(hi)
    return canvas

_EXTRUDED={k:_extrude(v) for k,v in VEHICLES.items()}

def vehicle_img(mode, angle_deg, scale=1.0, bank=0.0):
    """Oriented sprite. bank in [-1,1]: shear+squash to fake tilt into turn."""
    bank=max(-1.0,min(1.0,bank))
    key=(mode,int(round(angle_deg)),round(scale,2),round(bank,2))
    if key in _cache:
        return _cache[key]
    size=int(VEH_SIZE[mode]*scale)
    sp=_EXTRUDED[mode].resize((size*2,size*2),Image.LANCZOS)
    if abs(bank)>0.05:
        # shear sideways + squash vertically: wing/body tilt illusion
        shear=0.16*bank
        sp=sp.transform(sp.size,Image.AFFINE,(1,shear,-shear*sp.height/2,0,1-0.10*abs(bank),0.05*abs(bank)*sp.height),resample=Image.BICUBIC)
    sp=sp.rotate(-key[1],resample=Image.BICUBIC,expand=False)
    _cache[key]=sp
    return sp

def shadow_img(sp, alpha=110, blur=7):
    sh=Image.new("RGBA",sp.size,(0,0,0,0))
    sh.putalpha(sp.split()[3].point(lambda a:int(a*alpha/255)))
    return sh.filter(ImageFilter.GaussianBlur(blur))
