"""Build a review draft from the repository's existing free-workflow recording."""
from pathlib import Path
import json
import subprocess
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
FONT = 'C:/Windows/Fonts/segoeui.ttf'
BOLD = 'C:/Windows/Fonts/segoeuib.ttf'

def card(name, eyebrow, lines, footer):
    im = Image.new('RGB', (1920, 1080), '#0b1220')
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((130, 180, 230, 190), radius=5, fill='#55c8ff')
    d.text((130, 235), eyebrow, font=ImageFont.truetype(BOLD, 30), fill='#55c8ff')
    for i, line in enumerate(lines):
        d.text((125, 330+i*115), line, font=ImageFont.truetype(BOLD, 76), fill='#f5f7fb')
    for i, line in enumerate(footer):
        d.text((130, 730+i*58), line, font=ImageFont.truetype(FONT, 32), fill='#b7c6db')
    d.text((130, 980), 'SESSION CONTROL  /  FREE WORKFLOW  /  REVIEW DRAFT',
           font=ImageFont.truetype(BOLD, 23), fill='#71849f')
    im.save(HERE/name)

card('intro.png', 'A QUICK HOW-TO', ['Save your AI chat.', 'Resume with its context.'],
     ['Save a session  >  Browse your history  >  Resume in a new chat',
      'Recorded workflow from the repository demo'])
card('outro.png', 'BEFORE THIS DRAFT CAN BE PUBLISHED', ['One shot still needed:', 'the saved commit association.'],
     ['The source recording shows "Commit: n/a".',
      'Replace that shot with a session showing its actual branch and SHA.',
      'Installation links are ready in the accompanying YouTube description.'])

ass = '''[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,Segoe UI,36,&H00FFFFFF,&H00FFFFFF,&H00121B29,&H00121B29,-1,0,0,0,100,100,0,0,3,14,0,2,100,100,25,1
Style: Header,Segoe UI,25,&H00F9CC55,&H00FFFFFF,&H00121B29,&H00121B29,-1,0,0,0,100,100,0,0,3,9,0,8,70,70,18,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:06.00,0:01:00.83,Header,,0,0,0,,SESSION CONTROL  |  FREE HOW-TO  |  REVIEW DRAFT
Dialogue: 0,0:00:06.00,0:00:11.00,Caption,,0,0,0,,1. Save a conversation from your editor
Dialogue: 0,0:00:11.00,0:00:18.00,Caption,,0,0,0,,Run Session Control: Save Session...
Dialogue: 0,0:00:18.00,0:00:25.00,Caption,,0,0,0,,Choose the conversation and confirm its title
Dialogue: 0,0:00:25.00,0:00:32.00,Caption,,0,0,0,,The saved session is stored in your repository
Dialogue: 0,0:00:32.00,0:00:41.00,Caption,,0,0,0,,2. Browse your saved conversations
Dialogue: 0,0:00:41.00,0:00:48.00,Caption,,0,0,0,,Open a session to review its transcript
Dialogue: 0,0:00:48.00,0:00:54.00,Caption,,0,0,0,,3. Choose Resume This Session in Chat
Dialogue: 0,0:00:54.00,0:01:00.83,Caption,,0,0,0,,The saved conversation supplies context for the new chat
'''
(HERE/'captions.ass').write_text(ass, encoding='utf-8')
(HERE/'youtube-description.txt').write_text('''Title: How to save and resume AI chats with Session Control (free)

Save an AI chat into your repository, browse saved conversations, and resume a conversation as context in a new chat using Session Control's free workflow.

VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=darrenjmcleod.session-control
Open VSX: https://open-vsx.org/extension/darrenjmcleod/session-control

LOCAL REVIEW DRAFT ONLY: not approved for upload. The source footage has Commit: n/a and must be replaced with a genuine commit-association shot before publication. The ending review note must also be replaced before upload. No new live recording was captured.
''', encoding='utf-8')

filters = (
    '[0:v]fps=30,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[intro];'
    '[1:v]crop=2600:1870:0:38,scale=-2:900,fps=30,'
    'pad=1920:1080:(ow-iw)/2:90:color=0x0b1220,format=yuv420p,'
    'setsar=1,setpts=PTS-STARTPTS[demo];'
    '[2:v]fps=30,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[outro];'
    '[intro][demo][outro]concat=n=3:v=1:a=0,'
    'ass=captions.ass[v]'
)
command = ['ffmpeg','-hide_banner','-loglevel','warning','-y',
           '-loop','1','-t','6','-i','intro.png',
           '-ignore_loop','1','-i',str(ROOT/'media/screenshots/demo.gif'),
           '-loop','1','-t','14.17','-i','outro.png',
           '-f','lavfi','-i','anullsrc=r=48000:cl=stereo',
           '-filter_complex',filters,'-map','[v]','-map','3:a','-t','75',
           '-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p',
           '-c:a','aac','-b:a','96k','-movflags','+faststart','free-how-to-draft.mp4']
subprocess.run(command, cwd=HERE, check=True)
probe = subprocess.check_output(['ffprobe','-v','error','-show_entries',
    'format=duration,size:stream=codec_name,width,height,r_frame_rate',
    '-of','json',str(HERE/'free-how-to-draft.mp4')], text=True)
(HERE/'probe.json').write_text(probe, encoding='utf-8')
info = json.loads(probe)
assert 60 <= float(info['format']['duration']) <= 90
print(probe)
