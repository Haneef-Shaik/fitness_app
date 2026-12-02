from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import math

W,H,FPS=720,1280,24
OUT=Path('/private/tmp/fitlog-promo-frames')
OUT.mkdir(exist_ok=True)
BG='#0E0F0A'; FG='#F6F6EC'; MUT='#AFB2A3'; LIME='#CAFD00'; CARD='#20231A'
def font(n,bold=False):
    return ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial'+(' Bold' if bold else '')+'.ttf',n)
def text(d,xy,s,n=28,c=FG,b=False): d.text(xy,s,font=font(n,b),fill=c)
def box(d,r,c=CARD,rad=25): d.rounded_rectangle(r,radius=rad,fill=c)
def scene(t):
    im=Image.new('RGB',(W,H),BG); d=ImageDraw.Draw(im)
    text(d,(48,53),'FITLOG',30,LIME,True)
    text(d,(510,61),'PREVIEW',16,MUT,True)
    idx=min(int(t//4),5); u=t-idx*4
    # Ease-out entrance and quiet hold keep captions readable.
    e=1-(1-min(u/.65,1))**3; dy=int(35*(1-e))
    headlines=[('MAKE EVERY','REP COUNT.'),('YOUR NEXT SET.','ONE TAP AWAY.'),('FUEL YOUR','PROGRESS.'),('SEE HOW FAR','YOU HAVE COME.'),('YOUR GYM.','YOUR MOMENTUM.'),('BUILD YOUR','MOMENTUM.')]
    a,b=headlines[idx]
    text(d,(48,160+dy),a,49,FG,True);text(d,(48,220+dy),b,49,LIME,True)
    if idx==0:
        text(d,(48,321),'Training. Food. Progress. Together.',27,MUT)
        cx,cy=360,690
        d.arc((135,465,585,915),-90,270,fill=CARD,width=24)
        d.arc((135,465,585,915),-90,-90+300*min(u/2,1),fill=LIME,width=24)
        text(d,(230,627),'SHOW UP.',42,FG,True);text(d,(234,689),'LEVEL UP.',42,FG,True)
        text(d,(163,1000),'A clearer way to train consistently.',25,MUT)
    elif idx==1:
        box(d,(48,362,672,1070));text(d,(80,399),'PUSH DAY  /  SET 3 OF 4',21,MUT,True)
        text(d,(80,463),'Bench press',38,FG,True)
        box(d,(80,548,640,700),'#303527');text(d,(111,575),'80',72,FG,True);text(d,(223,615),'kg',25,MUT)
        text(d,(323,586),'×',50,MUT);text(d,(439,575),'8',72,FG,True);text(d,(514,615),'reps',25,MUT)
        text(d,(80,754),'Last time: 77.5 kg × 8',26,MUT)
        logged=u>2.1
        box(d,(80,883,640,987),LIME,45);text(d,(201 if logged else 236,916),'SET LOGGED' if logged else 'LOG SET',29,BG,True)
    elif idx==2:
        text(d,(48,321),'Describe it. Review it. Log it.',27,MUT)
        box(d,(48,390,672,550));text(d,(79,420),'YOUR MEAL',19,MUT,True);text(d,(79,462),'2 rotis and a bowl of dal',29,FG,True)
        box(d,(48,580,672,838));text(d,(80,612),'AI ESTIMATE · YOU CONFIRM',20,'#C5AEFF',True)
        text(d,(80,670),'Roti + dal',35,FG,True);text(d,(80,735),'Review foods and portions',25,MUT)
        box(d,(48,877,672,975),LIME,45);text(d,(177,909),'CONFIRM YOUR MEAL',27,BG,True)
        text(d,(48,1021),'AI food analysis is a Pro feature.',22,MUT)
    elif idx==3:
        box(d,(48,375,672,1010));text(d,(80,411),'BENCH PRESS  /  MAX LOAD',20,MUT,True)
        text(d,(80,475),'80 → 90 kg',58,FG,True);text(d,(80,552),'Your work, made visible.',26,MUT)
        pts=[(95,878),(193,850),(290,798),(389,803),(487,716),(617,661)]
        d.line(pts,fill='#414632',width=6)
        for i in range(5):
            f=max(0,min(1,(u-.3)*2-i*.4))
            if f:
                p,q=pts[i],pts[i+1];d.line([p,(p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f)],fill=LIME,width=7)
        text(d,(82,933),'ILLUSTRATIVE TRAINING DATA',17,MUT)
    elif idx==4:
        text(d,(48,321),'Stay connected. Stay in control.',27,MUT)
        for y,title,detail in [(405,'MEMBERSHIP','Know your validity and renewal.'),(605,'PROGRAMME OFFERS','Preview and choose your own plan.'),(805,'PERSONAL RECORDS','Your food and body data stay private.')]:
            box(d,(48,y,672,y+162));text(d,(79,y+29),title,23,LIME,True);text(d,(79,y+82),detail,24,FG)
    else:
        text(d,(48,345),'Train with intent.',34,FG);text(d,(48,402),'Track what matters.',34,MUT)
        box(d,(48,550,672,819),LIME,36);text(d,(88,591),'FITLOG',80,BG,True);text(d,(91,706),'Every set. A step forward.',29,BG,True)
        text(d,(48,913),'COMING SOON',29,LIME,True)
        text(d,(48,965),'Built for your next chapter.',27,MUT)
    d.line((48,1157,672,1157),fill='#33372A',width=2)
    d.line((48,1157,48+624*(t/24),1157),fill=LIME,width=3)
    text(d,(48,1190),'PRODUCT CONCEPT · UI AND DATA ILLUSTRATIVE',16,MUT)
    return im

if __name__=='__main__':
    for i in range(FPS*24): scene(i/FPS).save(OUT/f'{i:04}.jpg',quality=91)
    # A storyboard contact sheet for visual review.
    board=Image.new('RGB',(1080,1280),BG)
    for i in range(6): board.paste(scene(i*4+2).resize((360,640)),((i%3)*360,(i//3)*640))
    board.save(Path(__file__).parent/'storyboard.jpg',quality=94)
