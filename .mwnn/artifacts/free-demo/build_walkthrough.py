"""Create a 75-second walkthrough from actual captured VS Code states.

This is a sequence of captured steps, not a continuous screen recording.
Only the explicitly listed screenshot crops enter the exported video.
"""
from pathlib import Path
import json
import subprocess
from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent
FONT = 'C:/Windows/Fonts/segoeui.ttf'
BOLD = 'C:/Windows/Fonts/segoeuib.ttf'

def font(size, bold=False):
    return ImageFont.truetype(BOLD if bold else FONT, size)

def page(number, title, subtitle, source=None, box=None, max_height=590):
    canvas = Image.new('RGB', (1920,1080), '#0b1220')
    d = ImageDraw.Draw(canvas)
    d.text((112,70), 'SESSION CONTROL  /  FREE HOW-TO', font=font(25,True), fill='#55c8ff')
    d.text((110,140), title, font=font(58,True), fill='#f5f7fb')
    d.text((112,230), subtitle, font=font(29), fill='#b7c6db')
    if source:
        shot = Image.open(HERE/source).convert('RGB').crop(box)
        fitted = ImageOps.contain(shot, (1640,max_height), Image.Resampling.LANCZOS)
        # Permit enlarging small UI crops for legibility without changing text.
        ratio = min(1640/shot.width,max_height/shot.height)
        fitted = shot.resize((round(shot.width*ratio),round(shot.height*ratio)),Image.Resampling.LANCZOS)
        x = (1920-fitted.width)//2
        y = 340+(590-fitted.height)//2
        d.rounded_rectangle((x-14,y-14,x+fitted.width+14,y+fitted.height+14),radius=16,fill='#253249')
        canvas.paste(fitted,(x,y))
    d.text((112,990), 'Captured steps from VS Code  |  Save  >  Commit  >  Resume', font=font(23),fill='#8093ad')
    d.text((1770,990), f'{number:02}', font=font(23,True),fill='#55c8ff')
    return canvas

slides = []
def add(duration,title,subtitle,source=None,box=None,max_height=590):
    number=len(slides)+1
    file=f'walkthrough-{number:02}.png'
    im=page(number,title,subtitle,source,box,max_height)
    im.save(HERE/file)
    slides.append(dict(file=file,duration=duration,source=source,crop=box,title=title))

add(5,'How to save and resume an AI chat',
    'A 75-second walkthrough of Session Control’s free workflow.')
add(7,'1. Run Save Session...',
    'Open the Command Palette with Ctrl+Shift+P, then choose this command.',
    'step-command.png',(986,66,1575,91),150)
add(7,'Choose the chat provider',
    'This walkthrough saves a conversation from Copilot.',
    'step-provider.png',(980,5,1580,146),460)
add(7,'Pick the conversation to save',
    'Filter the picker by title and select the intended conversation.',
    'step-select-session.png',(980,5,1580,165),470)
add(6,'Give the saved session a useful title',
    'Confirm the title to save the conversation into your repository.',
    'step-title.png',(980,5,1580,100),330)
add(5,'Saved as a plain JSON file',
    'Session Control confirms the save. Your sessions live in .chat/.',
    'step-saved.png',(2090,1324,2552,1358),160)
add(12,'2. See the commit associated with the chat',
    'The saved session shows branch main and commit e40d975.',
    'step-commit.png',(1208,86,2026,414),590)
add(7,'3. Resume the saved conversation',
    'With the saved session open in its viewer, run Resume This Session in Chat.',
    'step-resume-command.png',(980,5,1580,96),330)
add(12,'The saved context loads in a fresh chat',
    'The confirmation identifies the same saved title and both turns: 2/2.',
    'step-resume-result.png',(2052,140,2545,380),590)
add(7,'Keep the conversation with your code',
    'Install Session Control — Marketplace and Open VSX links are in the description.')
assert sum(s['duration'] for s in slides)==75
(HERE/'walkthrough-manifest.json').write_text(json.dumps({'format':'captured-step walkthrough','duration':75,'slides':slides},indent=2),encoding='utf-8')

segments=[]
for i,s in enumerate(slides,1):
    out=f'walkthrough-segment-{i:02}.mp4'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-loop','1','-i',s['file'],
        '-t',str(s['duration']),'-vf',f"fps=30,fade=t=in:st=0:d=0.25,fade=t=out:st={s['duration']-0.25}:d=0.25,format=yuv420p",
        '-c:v','libx264','-preset','fast','-crf','18',out],cwd=HERE,check=True)
    segments.append(f"file '{out}'")
(HERE/'walkthrough-concat.txt').write_text('\n'.join(segments)+'\n',encoding='utf-8')
subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i','walkthrough-concat.txt',
    '-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-map','0:v','-map','1:a','-t','75',
    '-c:v','copy','-c:a','aac','-b:a','96k','-movflags','+faststart','free-how-to-walkthrough.mp4'],cwd=HERE,check=True)
probe=subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height,r_frame_rate',
    '-of','json','free-how-to-walkthrough.mp4'],cwd=HERE,text=True)
info=json.loads(probe)
assert float(info['format']['duration'])==75
(HERE/'walkthrough-probe.json').write_text(probe,encoding='utf-8')
(HERE/'youtube-description-walkthrough.txt').write_text('''Title: How to save AI chats, see their commit, and resume with Session Control (free)

Save a Copilot conversation into your repository, see the branch and commit stored with it, and resume the saved context in a fresh chat.

This 75-second how-to uses captured steps from VS Code. Saving, viewing commit metadata, and resuming are free Session Control features.

VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=darrenjmcleod.session-control
Open VSX: https://open-vsx.org/extension/darrenjmcleod/session-control

00:00 Free workflow overview
00:05 Save a conversation
00:37 See its branch and commit
00:49 Resume it in a fresh chat
01:08 Install Session Control
''',encoding='utf-8')
print(probe)
