"""Editable, illustrated product walkthroughs; no live app capture implied."""
from pathlib import Path
import sys, subprocess, math
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, '/private/tmp/fitlog-video-deps')
import imageio_ffmpeg

OUT=Path(__file__).parent/'demos'; OUT.mkdir(exist_ok=True)
W,H,FPS=720,1280,24
BG='#0E0F0A'; FG='#F6F6EC'; MUT='#AFB2A3'; LIME='#CAFD00'; CARD='#25281E'
def font(n,b=False): return ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial'+(' Bold' if b else '')+'.ttf',n)
def txt(d,x,y,s,n=25,c=FG,b=False): d.text((x,y),s,font=font(n,b),fill=c)
def rect(d,r,c=CARD,rad=22): d.rounded_rectangle(r,radius=rad,fill=c)

# Each state includes a visible user instruction and the resulting UI state.
FLOWS={
'01-workout':('TRAIN WITH FITLOG',[
 ('Start with a clear plan.','Choose the workout you want to do.','Today','Push day','6 exercises · 22 sets', [('YOUR PLAN','Chest · shoulders · triceps'),('LAST SESSION','Bench press · 77.5 kg × 8')],'Start workout'),
 ('Choose what this session counts toward.','Keep the actual workout date accurate.','Start workout','Today’s planned session','Actual date · Tue 13 Oct', [('SELECTED','Tue 13 Oct · Push day'),('ALTERNATIVE','Unscheduled workout')],'Start this session'),
 ('Enter the weight and reps.','Tap Log set to record the effort.','Push day','Bench press','Exercise 1 of 6 · set 1 of 4', [('WEIGHT','80 kg'),('REPS','8'),('LAST TIME','77.5 kg × 8')],'Log set'),
 ('Rest, then get ready for the next set.','End the timer when you are ready.','Rest','Set 1 logged','80 kg × 8 · saved locally', [('REST TIMER','01:24 remaining'),('NEXT SET','Bench press · set 2 of 4')],'End rest · next set'),
 ('Review before you finish.','Complete the session after your final set.','Workout review','Your work, recorded.','Push day · 48 minutes', [('COMPLETED','6 exercises · 22 logged sets'),('SESSION DATE','Tue 13 Oct'),('COUNTS TOWARD','Tue 13 Oct · Push day')],'Finish workout'),
 ('See the result of your effort.','Return next time with a useful reference.','Workout complete','Session saved','Push day · Tue 13 Oct', [('TRAINING SUMMARY','22 sets · 48 minutes'),('BENCH PRESS','80 kg × 8 · best set today'),('PLAN PROGRESS','Today’s occurrence complete')],'Back to Today')]),
'02-food-ai':('LOG FOOD WITH FITLOG',[
 ('Describe what you ate.','Open Food and choose AI meal entry.','Food · AI text','Describe your meal','English, Hindi or Hinglish', [('MEAL DESCRIPTION','2 rotis and a bowl of dal'),('YOU STAY IN CONTROL','Review estimates before saving.')],'Analyse description'),
 ('Watch the request status.','Queued means the analysis has not been sent.','Food · processing','Analysis queued','Your request is waiting to be sent.', [('CURRENT STATE','Queued · not yet sent'),('OPTIONAL ACTION','Cancel now to release reservation')],'Cancel queued request'),
 ('Check the suggested foods.','Select only the items you want to log.','Food · AI result','Review your meal','3 candidates · nothing saved yet', [('SELECTED · HIGH','Dal makhani · 210 kcal'),('SELECTED · REVIEW','Roti · 240 kcal'),('NOT SELECTED · UNSURE','Chaas · portion unresolved')],'Edit selected food / portion'),
 ('Correct the portion if needed.','Use a food match and a clear serving size.','Food · edit portion','Roti','Review the inferred quantity.', [('FOOD MATCH','Roti · whole wheat'),('QUANTITY','2 pieces'),('SERVING BASIS','40 g per piece · inferred')],'Apply portion'),
 ('Confirm the selected items.','This is the step that saves to your diary.','Food · confirm','Ready to log','Dinner · 2 selected items', [('DAL MAKHANI','1 katori · 210 kcal'),('ROTI','2 pieces · 240 kcal'),('SELECTED TOTAL','450 kcal · 18 g protein')],'Confirm 2 items to dinner'),
 ('Your diary now contains the meal.','Review or edit the saved entries later.','Food · diary','Dinner logged','2 confirmed items saved', [('DINNER','Dal makhani + roti'),('MEAL TOTAL','450 kcal · 18 g protein'),('PROVENANCE','AI estimate · reviewed by you')],'Back to Food')]),
'03-gym-programme':('CHOOSE YOUR PROGRAMME',[
 ('Open the offer from your gym.','A programme offer is a choice to review.','Gym','Iron Temple','Programme offer available', [('NEW OFFER','Foundation · version 2'),('YOUR MEMBERSHIP','Active · valid through 31 Oct')],'Review programme offer'),
 ('Preview the programme first.','See the training structure before accepting.','Programme offer','Foundation · v2','Shared by your gym manager', [('WEEKLY STRUCTURE','3 training days · full body'),('DAY 1 PREVIEW','Squat · bench press · row'),('OWNERSHIP','Accept to create your own copy.')],'Accept as my own copy'),
 ('Acceptance creates your own copy.','Your current programme stays unchanged.','Offer accepted','Your copy is ready','Foundation · version 2', [('OWNED PROGRAMME','Editable by you'),('CURRENT PROGRAMME','Push / Pull / Legs · unchanged'),('GYM VISIBILITY','Offer status only')],'Review owned programme'),
 ('Review the plan you now own.','Check exercises and prescriptions.','My programmes','Foundation','Your owned copy', [('DAY 1','Squat · 3 sets × 8 reps'),('DAY 1','Bench press · 3 sets × 8 reps'),('DAY 1','Row · 3 sets × 10 reps')],'Use as current programme'),
 ('Select it when you are ready.','Make the switch with an explicit action.','Select programme','Use Foundation?','Choose your current training programme.', [('NEW CURRENT PROGRAMME','Foundation · your owned copy'),('PREVIOUS PROGRAMME','Kept in My programmes')],'Confirm selection'),
 ('Your training plan is ready.','Start your next workout from Today.','Today','Foundation is current','Your choice · your training', [('NEXT WORKOUT','Day 1 · full body'),('PRIVATE BY DEFAULT','Gym cannot view food or body data.'),('PROGRAMME HISTORY','Previous programme retained')],'Start workout')])}

def draw_frame(key,t):
 label,states=FLOWS[key]; step=min(5,int(t/4));u=t-step*4
 heading,sub,screen,title,detail,cards,button=states[step]
 im=Image.new('RGB',(W,H),BG);d=ImageDraw.Draw(im)
 txt(d,40,33,'FITLOG',26,LIME,True);txt(d,40,82,label,16,MUT,True)
 # Wrap tutorial heading to fit the social portrait frame.
 words=heading.split();lines=[];line=''
 for word in words:
  trial=(line+' '+word).strip()
  if d.textlength(trial,font=font(34,True))>640:lines.append(line);line=word
  else:line=trial
 lines.append(line)
 for j,line in enumerate(lines):txt(d,40,125+j*42,line,34,FG,True)
 # Phone-shaped product demonstration, with a stable position across all scenes.
 rect(d,(54,254,666,1085),'#44483A',40);rect(d,(60,260,660,1079),'#14160F',35)
 txt(d,87,282,'9:41',16);rect(d,(294,277,426,291),'#050603',7)
 txt(d,88,330,screen.upper(),18,MUT,True)
 offset=int(15*(1-min(u/.4,1))**3)
 txt(d,88,382+offset,title,32,FG,True)
 txt(d,88,432+offset,detail,20,MUT)
 y=492
 for cap,value in cards:
  rect(d,(86,y,634,y+117));txt(d,108,y+20,cap,15,LIME if 'SELECTED' in cap else MUT,True)
  txt(d,108,y+58,value,21,FG,True);y+=132
 rect(d,(86,940,634,1022),LIME,38)
 n=23
 while d.textlength(button,font=font(n,True))>492:n-=1
 x=(720-d.textlength(button,font=font(n,True)))/2;txt(d,x,967,button,n,BG,True)
 # Tap pulse only on actual forward actions; queue status is a passive hold.
 passive=key=='02-food-ai' and step==1
 if 2.8<u<3.5 and step<5 and not passive:
  r=int(18+28*(u-2.8)/.7);d.ellipse((558-r,983-r,558+r,983+r),outline=FG,width=3)
 txt(d,40,1111,f'{step+1:02} / 06',19,LIME,True)
 # Subtitle on a fixed line separate from the phone UI.
 txt(d,40,1151,sub,22,FG)
 txt(d,40,1209,'ILLUSTRATED PRODUCT DEMO · SAMPLE DATA',15,MUT)
 if key=='02-food-ai':txt(d,40,1233,'AI FOOD ANALYSIS REQUIRES PRO · ESTIMATES NEED REVIEW',12,MUT)
 for i in range(6):rect(d,(165+i*87,1121,237+i*87,1125),LIME if i<=step else '#363A2C',2)
 return im

if __name__=='__main__':
 ff=imageio_ffmpeg.get_ffmpeg_exe()
 board=Image.new('RGB',(1080,1920),BG)
 for row,key in enumerate(FLOWS):
  target=OUT/(key+'.mp4')
  args=[ff,'-y','-f','rawvideo','-vcodec','rawvideo','-pix_fmt','rgb24','-s','720x1280','-r',str(FPS),'-i','-','-i',str(Path(__file__).parent/'backing.wav'),'-t','24','-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart',str(target)]
  with (OUT/(key+'.log')).open('w') as log:
   proc=subprocess.Popen(args,stdin=subprocess.PIPE,stderr=log)
   for i in range(24*FPS):proc.stdin.write(draw_frame(key,i/FPS).tobytes())
   proc.stdin.close()
   if proc.wait():raise RuntimeError('Encoding failed: '+key)
  for col,second in enumerate([2,10,22]):board.paste(draw_frame(key,second).resize((360,640)),(col*360,row*640))
  print('Exported '+str(target),flush=True)
 board.save(OUT/'storyboard.jpg',quality=93)
