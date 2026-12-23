white=color(255)

def col(x,y):
    loadPixels()
    return color(pixels[int(y*width+x)])    

def setup():
    global c1,c2
    background(255)
    c1=[]
    c2=[]
    size(400,200)
    strokeWeight(1)
    for i in range (5):
        c1.append([int(random(width)),int(random(height)),color(random(255),random(255),random(255))])
    for _ in c1:
        stroke(_[-1])
        point (_[0],_[1])
    
def draw():
    global c1,c2, white
    loadPixels()
    for c in c1:
        print(len(c1))
        if (0<c[0]<width-1 and 0<c[1]<height-1):
            if col(c[0]+1,c[1])==white:
                c2.append([c[0]+1,c[1],c[-1]])
                stroke(c[-1])
                point(c[0]+1,c[1])
                
            elif col(c[0]-1,c[1])==white:
                c2.append([c[0]-1,c[1],c[-1]])
                stroke(c[-1])
                point(c[0]-1,c[1])
                
            elif col(c[0],c[1]+1)==white:
                c2.append([c[0],c[1]+1,c[-1]])
                stroke(c[-1])
                point(c[0],c[1]+1)
            elif col(c[0],c[1]-1)==white:
                c2.append([c[0],c[1]-1,c[-1]])
                stroke(c[-1])
                point(c[0],c[1]-1)
    for c in c2:
        print(len(c2))
        if (0<c[0]<width-1 and 0<c[1]<height-1):
            if col(c[0]+1,c[1])==white:
                c1.append([c[0]+1,c[1],c[-1]])
                stroke(c[-1])
                point(c[0]+1,c[1])
                
            elif col(c[0]-1,c[1])==white:
                c1.append([c[0]-1,c[1],c[-1]])
                stroke(c[-1])
                point(c[0]-1,c[1])
                
            elif col(c[0],c[1]+1)==white:
                c1.append([c[0],c[1]+1,c[-1]])
                stroke(c[-1])
                point(c[0],c[1]+1)
            elif col(c[0],c[1]-1)==white:
                c1.append([c[0],c[1]-1,c[-1]])
                stroke(c[-1])
                point(c[0],c[1]-1)
